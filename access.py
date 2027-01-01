"""Optional team accounts. Account files contain salted password verifiers only."""

import argparse, os, json, time, hashlib, secrets, getpass, re
from pathlib import Path
from fastapi import Request, HTTPException, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

sessions = {}
attempts = {}


def path():
    return Path(os.getenv("NEXUS_USERS", "data/team.private"))


def enabled():
    return (
        bool(os.getenv("NEXUS_HOST"))
        or os.getenv("NEXUS_TEAM") == "1"
        or path().exists()
    )


def users():
    return json.loads(path().read_text()) if path().exists() else {}


def encode(password, salt):
    return hashlib.scrypt(
        password.encode(), salt=bytes.fromhex(salt), n=32768, r=8, p=2, maxmem=67108864
    ).hex()


def add(name, password, role):
    if (
        not re.fullmatch("[a-zA-Z0-9_-]{2,32}", name)
        or len(password) < 12
        or len(password) > 128
        or role not in ("admin", "editor", "viewer")
    ):
        raise ValueError("영문 계정 2~32자, 비밀번호 12~128자를 사용하세요.")
    data = users()
    salt = secrets.token_hex(16)
    data[name] = dict(role=role, salt=salt, secret=encode(password, salt))
    dest = path()
    temp = dest.with_suffix(".tmp-" + secrets.token_hex(4))
    with os.fdopen(
        os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w"
    ) as f:
        json.dump(data, f)
    temp.replace(dest)


def who(req):
    if not enabled():
        return dict(user="local", role="admin", team=False)
    key = req.cookies.get("nx", "")
    if key in sessions:
        name, salt, expires = sessions[key]
        account = users().get(name, {})
        if expires > time.time() and account.get("salt") == salt:
            return dict(user=name, role=account["role"], team=True)
        sessions.pop(key, None)
    return dict(user="", role="", team=True)


def allowed(req, identity):
    url = req.url.path
    if url == "/api/health":
        return True
    if not url.startswith("/api/") or url in [
        "/api/login",
        "/api/session",
        "/api/logout",
    ]:
        return True
    if not identity["user"]:
        return False
    if identity["role"] == "admin":
        return True
    if url.startswith(("/api/export/", "/api/audit")):
        return False
    if url.startswith(("/api/check-copy/", "/api/ask/")):
        return True
    if req.method == "GET":
        return True
    return identity["role"] == "editor" and url.startswith(
        (
            "/api/agent/",
            "/api/review/",
            "/api/suggest/",
            "/api/draft/",
            "/api/preview/",
            "/api/execute/",
        )
    )


class Credentials(BaseModel):
    name: str = Field(max_length=32)
    password: str = Field(max_length=128)


def routes(app):
    @app.get("/api/session")
    def session(request: Request):
        return who(request)

    @app.post("/api/logout")
    def logout(request: Request, response: Response):
        sessions.pop(request.cookies.get("nx", ""), None)
        response.delete_cookie("nx")
        return True

    @app.post("/api/login")
    def login(d: Credentials, request: Request, response: Response):
        ip = request.client.host if request.client else "local"
        now = time.time()
        attempts[ip] = [x for x in attempts.get(ip, []) if now - x < 60]
        if len(attempts[ip]) >= 8:
            raise HTTPException(429, "1분 후 다시 시도하세요.")
        attempts[ip].append(now)
        account = users().get(d.name)
        if not account or not secrets.compare_digest(
            account["secret"], encode(d.password, account["salt"])
        ):
            raise HTTPException(401, "계정 정보를 확인하세요.")
        for k, (_, _, exp) in list(sessions.items()):
            if exp <= now:
                sessions.pop(k, None)
        key = secrets.token_urlsafe(32)
        sessions[key] = (d.name, account["salt"], now + 28800)
        response.set_cookie(
            "nx",
            key,
            httponly=True,
            secure=request.url.scheme == "https" or os.getenv("NEXUS_SECURE") == "1",
            samesite="strict",
            max_age=28800,
        )
        return True


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("name")
    parser.add_argument("role", choices=["admin", "editor", "viewer"])
    a = parser.parse_args()
    password = getpass.getpass("비밀번호 (12자 이상) ")
    if password != getpass.getpass("다시 입력 "):
        raise SystemExit("비밀번호 불일치")
    add(a.name, password, a.role)
