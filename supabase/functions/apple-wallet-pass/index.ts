/**
 * DigiCon - Apple Wallet (.pkpass) issuance.
 *
 * POST { card_id } with the owner's Supabase JWT.
 * → { passBase64, filename }  ·  errors: { error, upgradeRequired? }
 *   (the shape src/lib/wallet.ts reads)
 *
 * Required secrets:
 *   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
 *   APPLE_PASS_TYPE_IDENTIFIER, APPLE_TEAM_IDENTIFIER
 *   APPLE_CERTIFICATE_PEM, APPLE_PRIVATE_KEY_PEM, APPLE_WWDR_CERTIFICATE_PEM
 * Optional:
 *   APP_ALLOWED_ORIGINS  CORS allowlist (legacy fallback: WALLET_ALLOWED_ORIGINS)
 *   PUBLIC_APP_URL       public site the pass links to and the icon is fetched
 *                        from; defaults to the first allowed origin
 */

import JSZip from 'npm:jszip@3.10.1';
import forge from 'npm:node-forge@1.3.1';
import {
  adminClient,
  appUrl,
  browserHandler,
  ConfigError,
  HttpError,
  readJson,
  required,
  requireUser,
} from '../_shared/supabaseClients.ts';
import { isPng, publicCardUrl } from '../_shared/stripe.ts';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Served from public/ by the SPA. PassKit requires icon.png in every pass. */
const ICON_ASSET = 'apple-touch-icon.png';

/**
 * Escapes text interpolated into a pass `attributedValue`, which PassKit
 * renders as limited HTML. Card fields are user-controlled, so raw
 * interpolation allowed markup injection into the rendered pass.
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * PassKit accepts colours only as `rgb(r,g,b)`.
 *
 * Cards store hex (`#007AFF`), which was passed through verbatim. iOS rejects
 * the resulting pass, so every generated .pkpass failed to open.
 */
function toPassKitColor(value: unknown, fallback = 'rgb(0,122,255)'): string {
  const raw = String(value ?? '').trim();

  if (/^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/i.test(raw)) {
    return raw;
  }

  const long = raw.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (long) {
    return `rgb(${parseInt(long[1], 16)},${parseInt(long[2], 16)},${parseInt(long[3], 16)})`;
  }

  const short = raw.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  if (short) {
    const expand = (c: string) => parseInt(c + c, 16);
    return `rgb(${expand(short[1])},${expand(short[2])},${expand(short[3])})`;
  }

  return fallback;
}

function normalizePem(value: string): string {
  return value.replace(/\\n/g, '\n').trim();
}

function toBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)),
    );
  }

  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

async function sha1Hex(value: Uint8Array): Promise<string> {
  // Copy into a plain ArrayBuffer view: WebCrypto's types reject SharedArrayBuffer-backed arrays.
  const digest = await crypto.subtle.digest('SHA-1', new Uint8Array(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function safeFilename(name: string): string {
  return (
    name
      .trim()
      .replace(/\s+/g, '_')
      .replace(/[^a-zA-Z0-9._-]/g, '')
      .slice(0, 80) || 'digicon-card'
  );
}

/**
 * A PNG from the public site, or null. The SPA host answers unknown paths with
 * index.html and status 200, so the bytes are checked for a PNG signature.
 */
async function getPublicAsset(path: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(`${appUrl()}/${path.replace(/^\//, '')}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return isPng(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

function makePassJson(card: Record<string, unknown>, publicUrl: string) {
  const fullName = String(card.full_name || 'DigiCon Contact');
  const company = String(card.company || 'DigiCon');
  const website = String(card.website || '');
  const phone = String(card.phone || '');
  const email = String(card.email || '');

  const genericFields = [
    { key: 'name', label: 'NAME', value: fullName },
  ];

  if (card.job_title) {
    genericFields.push({
      key: 'title',
      label: 'TITLE',
      value: String(card.job_title),
    });
  }

  const secondaryFields = [];
  if (company) {
    secondaryFields.push({
      key: 'company',
      label: 'COMPANY',
      value: company,
    });
  }

  if (phone) {
    secondaryFields.push({
      key: 'phone',
      label: 'PHONE',
      value: phone,
      attributedValue: `<a href="tel:${escapeHtml(phone)}">${escapeHtml(phone)}</a>`,
    });
  }

  if (email) {
    secondaryFields.push({
      key: 'email',
      label: 'EMAIL',
      value: email,
      attributedValue: `<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>`,
    });
  }

  const auxiliaryFields = [];
  if (website) {
    // Only http(s) becomes a link. Interpolating an unvalidated scheme allowed
    // javascript: and data: URLs to reach the rendered pass.
    const isSafeLink = /^https?:\/\//i.test(website);

    auxiliaryFields.push({
      key: 'website',
      label: 'WEB',
      value: website,
      ...(isSafeLink
        ? {
            attributedValue: `<a href="${escapeHtml(website)}">${escapeHtml(website)}</a>`,
          }
        : {}),
    });
  }

  // Scannable: the QR opens the public card. `barcode` is for iOS 8 and older.
  const barcode = {
    format: 'PKBarcodeFormatQR',
    message: publicUrl,
    messageEncoding: 'iso-8859-1',
    altText: fullName,
  };

  return {
    formatVersion: 1,
    passTypeIdentifier: required('APPLE_PASS_TYPE_IDENTIFIER'),
    serialNumber: String(card.id),
    teamIdentifier: required('APPLE_TEAM_IDENTIFIER'),
    organizationName: company,
    description: `${fullName} - DigiCon digital business card`,
    logoText: 'DigiCon',
    foregroundColor: 'rgb(255,255,255)',
    backgroundColor: toPassKitColor(card.card_color),
    labelColor: 'rgb(255,255,255)',
    generic: {
      primaryFields: genericFields,
      secondaryFields,
      auxiliaryFields,
      backFields: [
        {
          key: 'card',
          label: 'DIGITAL BUSINESS CARD',
          value: publicUrl,
        },
        ...(card.address
          ? [
              {
                key: 'address',
                label: 'ADDRESS',
                value: String(card.address),
              },
            ]
          : []),
        // No bio: a business card is not a résumé.
      ],
    },
    barcodes: [barcode],
    barcode,
    userInfo: {
      cardId: String(card.id),
      publicUrl,
    },
  };
}

// Synchronous: node-forge performs no async work here.
function signManifest(
  manifestJson: string,
  certificatePem: string,
  privateKeyPem: string,
  wwdrPem: string,
): Uint8Array {
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(manifestJson, 'utf8');

  const certificate = forge.pki.certificateFromPem(certificatePem);
  const wwdrCertificate = forge.pki.certificateFromPem(wwdrPem);
  const privateKey = forge.pki.privateKeyFromPem(privateKeyPem);

  p7.addCertificate(certificate);
  p7.addCertificate(wwdrCertificate);
  p7.addSigner({
    key: privateKey,
    certificate,
    digestAlgorithm: forge.pki.oids.sha1,
    authenticatedAttributes: [
      {
        type: forge.pki.oids.contentType,
        value: forge.pki.oids.data,
      },
      {
        type: forge.pki.oids.messageDigest,
      },
      {
        type: forge.pki.oids.signingTime,
        value: new Date(),
      },
    ],
  });

  p7.sign({ detached: true });

  return base64ToBytes(forge.util.encode64(forge.asn1.toDer(p7.toAsn1()).getBytes()));
}

async function buildPkpass(card: Record<string, unknown>): Promise<Uint8Array> {
  // Read every secret before any network work, so a misconfigured deployment
  // fails fast with 503.
  const certificatePem = normalizePem(required('APPLE_CERTIFICATE_PEM'));
  const privateKeyPem = normalizePem(required('APPLE_PRIVATE_KEY_PEM'));
  const wwdrPem = normalizePem(required('APPLE_WWDR_CERTIFICATE_PEM'));

  const publicUrl = publicCardUrl(appUrl(), card as { id: unknown; slug?: unknown });
  const passJson = JSON.stringify(makePassJson(card, publicUrl));
  const passBytes = toBytes(passJson);

  // icon.png is mandatory: iOS refuses a pass without it. Fail as "not
  // configured" rather than ship a pass that will not open.
  const logo = await getPublicAsset(ICON_ASSET);
  if (!logo) throw new ConfigError(`public asset ${ICON_ASSET}`);

  const manifest: Record<string, string> = {
    'pass.json': await sha1Hex(passBytes),
  };

  const images = ['icon.png', 'icon@2x.png', 'logo.png', 'logo@2x.png'];
  const logoHash = await sha1Hex(logo);
  for (const name of images) manifest[name] = logoHash;

  const manifestJson = JSON.stringify(manifest);
  const signature = signManifest(manifestJson, certificatePem, privateKeyPem, wwdrPem);

  const zip = new JSZip();
  zip.file('pass.json', passBytes);
  zip.file('manifest.json', manifestJson);
  zip.file('signature', signature);
  for (const name of images) zip.file(name, logo);

  return new Uint8Array(
    await zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    }),
  );
}

Deno.serve(
  browserHandler(
    async (request) => {
      /*
       * Wallet issuance is an authenticated, owner-only, paid action. The
       * caller is validated by Supabase Auth; tokens issued to "Sign in with
       * DigiCon" apps are refused (identity only).
       */
      const user = await requireUser(request);

      const body = await readJson(request);
      const cardId = String(body.card_id ?? '').trim();

      // Strict RFC 4122 shape.
      if (!UUID_RE.test(cardId)) {
        throw new HttpError(400, 'A valid card_id is required.');
      }

      const admin = adminClient();
      const { data: card, error } = await admin
        .from('business_cards')
        .select(
          'id,slug,user_id,full_name,job_title,company,email,phone,website,address,photo_url,card_color,accent_color,is_active',
        )
        .eq('id', cardId)
        .eq('is_active', true)
        .maybeSingle();

      if (error) {
        console.error('Card lookup failed:', error);
        throw new HttpError(500, 'Unable to load the business card.');
      }

      // Not-found and not-yours return an identical response so this endpoint
      // cannot be used to enumerate which card UUIDs exist.
      if (!card || card.user_id !== user.id) {
        throw new HttpError(404, 'Active business card not found.');
      }

      /*
       * Wallet download is a paid entitlement, enforced here because the
       * browser preflight in src/lib/wallet.ts can be bypassed.
       */
      const { data: walletAllowed, error: capabilityError } = await admin.rpc(
        'digicon_has_capability',
        { p_user_id: user.id, p_capability: 'wallet.export', p_resource_id: card.id },
      );
      if (capabilityError) throw capabilityError;

      if (walletAllowed !== true) {
        throw new HttpError(
          402,
          'Apple Wallet download is available after upgrading your DigiCon plan.',
          { upgradeRequired: true },
        );
      }

      const pass = await buildPkpass(card);

      return {
        passBase64: bytesToBase64(pass),
        filename: `${safeFilename(String(card.full_name))}.pkpass`,
      };
    },
    {
      errorKey: 'error',
      internalError: 'Unable to generate the Apple Wallet pass.',
      notConfigured: 'Apple Wallet is not configured for this deployment.',
    },
  ),
);
