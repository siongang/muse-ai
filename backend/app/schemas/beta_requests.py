from typing import Annotated

from email_validator import EmailNotValidError, validate_email
from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator


class BetaRequestCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: Annotated[str, StringConstraints(strip_whitespace=True, max_length=254)]

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        try:
            # Validate address syntax locally without querying DNS.
            email = validate_email(value, check_deliverability=False).normalized
        except EmailNotValidError:
            raise ValueError("Invalid email address") from None
        return email.lower()
