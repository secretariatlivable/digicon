import { Link } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  CalendarClock,
  Download,
  Handshake,
  IdCard,
  MapPin,
  NotebookPen,
  ShieldCheck,
  Users,
} from "lucide-react";
import { PublicLayout } from "@/components/layout/Layouts";
import BannerImage from "@/components/brand/BannerImage";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/GlassCard";
import { Pullquote, Section, SectionHeading } from "@/components/ui/Section";
import { cn } from "@/lib/utils";

const GOLD_BUTTON =
  "min-h-[48px] border border-[#f8e49b]/80 bg-gradient-to-b from-[#fff1a4] via-[#d4af37] to-[#9c6b10] text-[#061a3a] shadow-[0_10px_28px_rgba(212,175,55,0.28)] hover:from-[#fff9c9] hover:via-[#e7c75b] hover:to-[#b57a12] hover:text-[#04142e]";

const OUTLINE_BUTTON =
  "min-h-[48px] border border-[#d4af37]/45 bg-white/[0.04] text-[#f5dd8d] hover:bg-white/[0.10]";

const GLASS_SURFACE =
  "border border-[#d4af37]/25 bg-gradient-to-br from-white/[0.10] via-[#123567]/35 to-[#061a3a]/80 backdrop-blur-xl";

/** Where DigiCon sits between a static card and enterprise sales software. */
const POSITIONING = [
  {
    label: "A digital business card",
    tone: "muted",
    points: [
      "Shares your name, links and QR",
      "Ends the moment the contact is saved",
      "Knows nothing about what happens next",
    ],
  },
  {
    label: "DigiCon",
    tone: "gold",
    points: [
      "Starts with your card, then captures the connection",
      "Keeps where you met, what you discussed and what they need",
      "Gives every relationship one clear next action",
      "Shows whether your network is actually growing",
    ],
  },
  {
    label: "An enterprise CRM",
    tone: "muted",
    points: [
      "Built for pipelines and sales teams",
      "Heavy setup, training and data entry",
      "Overkill for a founder, consultant or recruiter",
    ],
  },
] as const;

const PRINCIPLES = [
  {
    icon: Download,
    title: "Your network belongs to you",
    body: "Your profile, connections and notes are yours. You can export them and delete them. DigiCon is a place to keep your relationships, not a place that keeps them from you.",
  },
  {
    icon: Handshake,
    title: "Capture is consensual and two-way",
    body: "Anyone can save your card without an account. Sharing their details back is always optional — never a form wall in front of your card.",
  },
  {
    icon: BarChart3,
    title: "We measure relationships, not views",
    body: "Card views are easy to count and easy to inflate. The number we care about is meaningful connections: introductions that became a relationship with context and a next step.",
  },
  {
    icon: CalendarClock,
    title: "One clear next action beats a busy dashboard",
    body: "A relationship moves forward when someone does something specific by a specific date. DigiCon is built around that single action, not around more fields to fill in.",
  },
] as const;

const LOOP = [
  { icon: IdCard, title: "Identity & Share", body: "One card, shared by QR, link, NFC, chat or wallet." },
  { icon: Users, title: "Connect", body: "An introduction becomes a captured, two-way connection." },
  { icon: NotebookPen, title: "Remember", body: "The context of the conversation stays with the person." },
  { icon: CalendarClock, title: "Follow Up", body: "One next action with a due date, before the moment goes cold." },
  { icon: BarChart3, title: "Grow", body: "Relationship health, sources and opportunities you can see." },
] as const;

const AUDIENCES = [
  "Founders",
  "SME owners",
  "Consultants",
  "Freelancers",
  "Sales & business development",
  "Recruiters",
  "Agency owners",
  "Community leaders",
  "Public servants & civic organisers",
] as const;

export default function About() {
  return (
    <PublicLayout>
      {/* Hero */}
      <Section size="lg" aria-labelledby="about-title">
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.1fr]">
          <div className="min-w-0">
            <p className="label-caps text-[#f5dd8d]">About DigiCon</p>
            <h1
              id="about-title"
              className="font-heading mt-2 break-words text-3xl font-extrabold leading-[1.12] sm:text-4xl lg:text-5xl"
              data-testid="about-heading"
            >
              We built the part that comes
              <span className="block text-[#f5dd8d]">after the handshake.</span>
            </h1>
            <p className="dense mt-5 max-w-lg text-base text-muted-foreground sm:text-lg">
              DigiCon exists because introductions are easy and remembering is
              hard. Most tools stop at the exchange. The value of a professional
              relationship is in everything that follows it.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button
                render={<Link to="/signup" />}
                size="lg"
                className={GOLD_BUTTON}
                data-testid="about-primary-cta"
              >
                Create Your DigiCon
                <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
              </Button>
              <Button
                render={<Link to="/#how-it-works" />}
                size="lg"
                className={OUTLINE_BUTTON}
                data-testid="about-how-it-works"
              >
                See How It Works
              </Button>
            </div>
          </div>

          <figure className="min-w-0 overflow-hidden rounded-2xl border border-[#d4af37]/30 shadow-[0_18px_50px_rgba(3,12,32,0.45)]">
            <BannerImage
              name="meaningful-connections-team"
              priority
              sizes="(min-width: 1024px) 50vw, 100vw"
              alt="Professionals exchanging DigiCon cards by QR code at an event while a laptop shows a contact timeline with the meeting, the shared card and the next action"
              testId="about-hero-image"
            />
          </figure>
        </div>
      </Section>

      {/* The problem */}
      <Section size="md" bordered width="narrow" aria-labelledby="about-why-title">
        <SectionHeading
          id="about-why-title"
          kicker="Why DigiCon exists"
          title="A stack of business cards is not a network"
        />
        <div className="dense mt-6 space-y-4 text-base leading-7 text-muted-foreground">
          <p>
            You meet someone worthwhile at a conference, a client visit or a
            community event. You exchange details. A week later you remember
            the face but not the conversation — what they needed, what you
            promised, why it mattered.
          </p>
          <p>
            Digital business cards made the exchange faster. They did not fix
            what happens after it. DigiCon keeps the context with the person and
            turns every introduction into a relationship you can actually act
            on.
          </p>
        </div>
        <Pullquote className="mt-8 text-[#f5dd8d]">
          The card is the entry point. The relationship is the product.
        </Pullquote>
      </Section>

      {/* Positioning */}
      <Section size="md" bordered aria-labelledby="about-position-title">
        <SectionHeading
          id="about-position-title"
          kicker="Where we sit"
          title="More useful than a card. Far simpler than a CRM."
          lede="DigiCon sits in the space between the two, for people whose relationships carry real career or business value."
        />
        <div className="mt-10 grid gap-4 lg:grid-cols-3" data-testid="about-positioning">
          {POSITIONING.map((column) => {
            const highlight = column.tone === "gold";
            return (
              <GlassCard
                key={column.label}
                variant="chrome"
                className={cn(
                  "h-full p-6",
                  highlight
                    ? "border border-[#d4af37]/60 bg-[radial-gradient(circle_at_top,#264c7f_0%,#0b2451_55%,#061a3a_100%)] lg:-my-3 lg:py-9"
                    : GLASS_SURFACE,
                )}
              >
                <h3
                  className={cn(
                    "font-heading text-lg font-bold",
                    highlight ? "text-[#f5dd8d]" : "text-white/80",
                  )}
                >
                  {column.label}
                </h3>
                <ul className="dense mt-4 space-y-2.5 text-sm">
                  {column.points.map((point) => (
                    <li
                      key={point}
                      className={cn(
                        "flex gap-2",
                        highlight ? "text-white" : "text-muted-foreground",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "mt-2 h-1.5 w-1.5 shrink-0 rounded-full",
                          highlight ? "bg-[#d4af37]" : "bg-white/30",
                        )}
                      />
                      {point}
                    </li>
                  ))}
                </ul>
              </GlassCard>
            );
          })}
        </div>
      </Section>

      {/* The loop */}
      <Section size="md" bordered width="wide" aria-labelledby="about-loop-title">
        <SectionHeading
          id="about-loop-title"
          kicker="What DigiCon does"
          title="One loop, from a first hello to a growing network"
        />
        <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {LOOP.map((step, index) => {
            const Icon = step.icon;
            return (
              <li key={step.title}>
                <GlassCard variant="chrome" className={cn(GLASS_SURFACE, "h-full p-5")}>
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#d4af37]/30 bg-[#d4af37]/15 text-[#f5dd8d]">
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <p className="label-caps mt-4 text-[#f5dd8d]">Step {index + 1}</p>
                  <h3 className="font-heading mt-1 text-base font-bold">{step.title}</h3>
                  <p className="dense mt-1.5 text-sm text-muted-foreground">{step.body}</p>
                </GlassCard>
              </li>
            );
          })}
        </ol>
      </Section>

      {/* Principles */}
      <Section size="md" bordered aria-labelledby="about-principles-title">
        <SectionHeading
          id="about-principles-title"
          kicker="What we believe"
          title="Four principles behind every feature"
        />
        <div className="mt-10 grid gap-4 sm:grid-cols-2" data-testid="about-principles">
          {PRINCIPLES.map((principle) => {
            const Icon = principle.icon;
            return (
              <GlassCard
                key={principle.title}
                variant="chrome"
                className={cn(GLASS_SURFACE, "h-full p-6")}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#d4af37]/30 bg-[#d4af37]/15 text-[#f5dd8d]">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <h3 className="font-heading mt-4 text-lg font-bold">{principle.title}</h3>
                <p className="dense mt-2 text-sm leading-6 text-muted-foreground">
                  {principle.body}
                </p>
              </GlassCard>
            );
          })}
        </div>
      </Section>

      {/* Audience + origin */}
      <Section size="md" bordered aria-labelledby="about-audience-title">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div className="min-w-0">
            <SectionHeading
              id="about-audience-title"
              kicker="Who we build for"
              title="Anyone whose relationships carry real value"
              align="left"
            />
            <ul className="mt-6 flex flex-wrap gap-2" data-testid="about-audiences">
              {AUDIENCES.map((audience) => (
                <li
                  key={audience}
                  className="rounded-full border border-[#d4af37]/25 bg-white/[0.06] px-3 py-1.5 text-sm text-[#f5dd8d] backdrop-blur-md"
                >
                  {audience}
                </li>
              ))}
            </ul>

            <GlassCard variant="thin" className="mt-8 flex gap-3 rounded-xl p-4">
              <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#f5dd8d]" aria-hidden />
              <p className="dense text-sm leading-6 text-muted-foreground">
                <span className="font-semibold text-white">Made in the Philippines, for Asia.</span>{" "}
                DigiCon starts with the Philippine market — professionals, SMEs,
                institutions and communities — and is designed for the way people
                network across Asia.
              </p>
            </GlassCard>

            <GlassCard variant="thin" className="mt-3 flex gap-3 rounded-xl p-4">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#f5dd8d]" aria-hidden />
              <p className="dense text-sm leading-6 text-muted-foreground">
                <span className="font-semibold text-white">Privacy by design.</span>{" "}
                We follow privacy-by-design principles consistent with the
                Philippine Data Privacy Act of 2012.{" "}
                <Link to="/privacy" className="font-medium text-[#f5dd8d] underline-offset-4 hover:underline">
                  Read the Privacy Policy
                </Link>
                .
              </p>
            </GlassCard>
          </div>

          <figure className="min-w-0 overflow-hidden rounded-2xl border border-[#d4af37]/30 shadow-[0_18px_50px_rgba(3,12,32,0.45)]">
            <BannerImage
              name="digital-leadership"
              alt="A local official, students, a public servant and older residents using DigiCon together outside a municipal hall, under the banner A Digitally Connected Philippines"
              testId="about-origin-image"
            />
          </figure>
        </div>
      </Section>

      {/* CTA */}
      <Section size="lg" aria-labelledby="about-cta-title">
        <GlassCard
          variant="chrome"
          className="border border-[#d4af37]/45 bg-[radial-gradient(circle_at_top,#264c7f_0%,#0b2451_42%,#061a3a_100%)] p-8 text-center shadow-[0_24px_80px_rgba(0,0,0,0.35)] sm:p-12"
        >
          <h2 id="about-cta-title" className="font-heading text-2xl font-extrabold sm:text-3xl">
            Start with your card. Keep the relationship.
          </h2>
          <p className="dense mx-auto mt-4 max-w-lg text-muted-foreground">
            Questions, partnerships or press? Write to{" "}
            <a
              href="mailto:digicon@asilvainnovations.com"
              className="font-medium text-[#f5dd8d] underline-offset-4 hover:underline"
            >
              digicon@asilvainnovations.com
            </a>
            .
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Button
              render={<Link to="/signup" />}
              size="lg"
              className={GOLD_BUTTON}
              data-testid="about-footer-cta"
            >
              Create Your DigiCon
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
            </Button>
            <Button
              render={<Link to="/support" />}
              size="lg"
              className={OUTLINE_BUTTON}
              data-testid="about-support-cta"
            >
              Contact Support
            </Button>
          </div>
        </GlassCard>
      </Section>
    </PublicLayout>
  );
}
