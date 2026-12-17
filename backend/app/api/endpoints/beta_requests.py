"""Opt-in, write-only beta interest collection."""

import os

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.beta_requests import BetaRequestCreate
from app.services.beta_requests import record_beta_request


class BetaRequestRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle_request(request: Request) -> Response:
            if os.getenv("MUSICAI_BETA_REQUESTS") != "1":
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")
            try:
                return await handler(request)
            except RequestValidationError:
                # FastAPI's default validation response can contain submitted fields.
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Invalid email request") from None

        return handle_request


router = APIRouter(route_class=BetaRequestRoute, include_in_schema=False)


@router.post("/beta-requests", status_code=status.HTTP_202_ACCEPTED, response_class=Response)
def request_beta(body: BetaRequestCreate, db: Session = Depends(get_db)) -> Response:
    try:
        record_beta_request(db, body.email)
    except SQLAlchemyError:
        # SQLAlchemy exceptions can contain the email in bound parameters.
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Could not save request") from None
    return Response(status_code=status.HTTP_202_ACCEPTED)
