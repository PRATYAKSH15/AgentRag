import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app


@pytest.mark.asyncio
async def test_signup_and_login():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        signup_resp = await client.post("/api/v1/auth/signup", json={
            "email": "test@example.com",
            "full_name": "Test User",
            "password": "password123",
        })
        assert signup_resp.status_code == 201
        data = signup_resp.json()
        assert "access_token" in data
        assert "refresh_token" in data

        login_resp = await client.post("/api/v1/auth/login", json={
            "email": "test@example.com",
            "password": "password123",
        })
        assert login_resp.status_code == 200


@pytest.mark.asyncio
async def test_health():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/v1/health")
        assert resp.status_code == 200
        assert resp.json()["status"] == "ok"
