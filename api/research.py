"""Vercel function. Only the browser holds persistent notebook data."""
import json
import sqlite3
from contextlib import closing
from http.server import BaseHTTPRequestHandler

from app import SCHEMA, api


def dispatch(data):
    with closing(sqlite3.connect(":memory:")) as db:
        db.executescript(SCHEMA)
        if data.get("action") == "prepare":
            if data.get("pdf"):
                raise ValueError("PDF는 브라우저에서 읽어 주세요.")
            return api(db, data)
        if data.get("action") not in ("ask", "explore"):
            raise ValueError("지원하지 않는 요청입니다.")
        db.execute("INSERT INTO sessions VALUES (?,?,?,?,?)",
                   (1, *data["labels"], data["lecture"]))
        for question, result in data.get("history", [])[-6:]:
            db.execute("INSERT INTO turns(sid,question,result) VALUES (1,?,?)",
                       (question, json.dumps(result)))
        if data.get("card"):
            db.execute("INSERT INTO turns(sid,question,result) VALUES (1,?,?)",
                       ("선택한 탐색", json.dumps({"cards": data.get("cards", [])})))
        return api(db, dict(data, id=1))["turns"][-1]


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", 0))
            if self.headers.get_content_type() != "application/json" or not 0 < size <= 4400000:
                raise ValueError("요청 크기 또는 형식을 확인하세요.")
            result = dispatch(json.loads(self.rfile.read(size)))
            status = 200
        except (ValueError, TypeError, AttributeError, KeyError, sqlite3.Error):
            result, status = "강의 내용과 입력 형식을 확인하세요.", 400
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())
