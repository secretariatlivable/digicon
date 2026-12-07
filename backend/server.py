from contextlib import asynccontextmanager
from fastapi import FastAPI, APIRouter
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import logging
from pathlib import Path


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
from lib import settings
from lib.db import client


# Startup runs before the yield, shutdown after it. Add your own setup/teardown here.
@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.validate_settings()
    settings.log_insecure_defaults()
    yield
    client.close()


# Create the main app without a prefix
app = FastAPI(lifespan=lifespan)

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


from routers import auth as auth_routes  # noqa: E402
from routers import cards as card_routes  # noqa: E402
from routers import content as content_routes  # noqa: E402
from routers import followups as followup_routes  # noqa: E402
from routers import insights as insight_routes  # noqa: E402
from routers import payments as payment_routes  # noqa: E402
from routers import relationships as relationship_routes  # noqa: E402

api_router.include_router(auth_routes.router)
api_router.include_router(card_routes.router)
api_router.include_router(card_routes.public_router)
api_router.include_router(relationship_routes.router)
api_router.include_router(followup_routes.router)
api_router.include_router(insight_routes.router)
api_router.include_router(content_routes.router)
api_router.include_router(content_routes.admin_router)
api_router.include_router(payment_routes.router)
api_router.include_router(payment_routes.webhook_router)

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    # Credentials only with an explicit origin list; never combine them with a wildcard.
    allow_credentials="*" not in settings.CORS_ORIGINS,
    allow_origins=settings.CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)
