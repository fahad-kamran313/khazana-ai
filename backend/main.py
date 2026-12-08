from fastapi import FastAPI

app = FastAPI(title="Khazana AI")
@app.get("/health")
def health():
    return {"status": "ok"}

