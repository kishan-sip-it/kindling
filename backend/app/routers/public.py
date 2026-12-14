"""routers/public.py — the unauthenticated lead-capture endpoint. This is
the only endpoint in the whole app with no auth dependency at all, by
design: it's the public form a prospect fills in on the marketing site."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import LeadOut, PublicLeadCreate, lead_out
from app.services.lead_service import create_public_lead

router = APIRouter(prefix="/api/public", tags=["public"])


@router.post("/leads", response_model=LeadOut, status_code=status.HTTP_201_CREATED)
def submit_lead(payload: PublicLeadCreate, db: Session = Depends(get_db)):
    lead = create_public_lead(db, payload)
    return lead_out(lead)
