from fastapi import HTTPException


def error(status: int, code: str, **details):
    return HTTPException(status, detail={"code": code, **details})
