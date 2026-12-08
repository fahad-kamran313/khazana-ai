from pathlib import Path

from dotenv import dotenv_values
from supabase import create_client

settings = dotenv_values(Path(__file__).with_name(".env"))

supabase = create_client(
    settings["SUPABASE_URL"],
    settings["SUPABASE_SECRET_KEY"],
)