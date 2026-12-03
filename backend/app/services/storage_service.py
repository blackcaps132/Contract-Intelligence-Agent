from typing import Optional
from supabase import Client, create_client
from app.config import SUPABASE_SERVICE_ROLE_KEY, SUPABASE_STORAGE_BUCKET, SUPABASE_URL

_supabase_client: Optional[Client] = None


def get_supabase_client() -> Client:
    """Lazily initializes and returns the Supabase client using the service role key."""
    global _supabase_client
    if _supabase_client is None:
        if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
            raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured.")
        _supabase_client = create_client(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    return _supabase_client


def upload_contract_file(object_path: str, data: bytes, content_type: str = "application/octet-stream") -> str:
    """Uploads raw contract bytes to the configured Supabase Storage bucket."""
    client = get_supabase_client()
    client.storage.from_(SUPABASE_STORAGE_BUCKET).upload(
        path=object_path,
        file=data,
        file_options={"content-type": content_type, "upsert": "true"},
    )
    return object_path


def get_signed_url(object_path: str, expires_in: int = 3600) -> str:
    """Generates a time-limited signed URL for downloading a stored contract file."""
    client = get_supabase_client()
    res = client.storage.from_(SUPABASE_STORAGE_BUCKET).create_signed_url(object_path, expires_in)
    return res.get("signedURL") or res.get("signedUrl") or ""


def delete_contract_file(object_path: str) -> None:
    """Deletes a stored contract file from Supabase Storage."""
    client = get_supabase_client()
    client.storage.from_(SUPABASE_STORAGE_BUCKET).remove([object_path])
