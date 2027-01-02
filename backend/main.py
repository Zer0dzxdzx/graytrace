from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from backend.api.analyze import router as analyze_router
from backend.api.cases import get_case_repository
from backend.api.cases import router as cases_router
from backend.api.collectors import router as collectors_router
from backend.api.health import router as health_router
from backend.api.lexicon import router as lexicon_router
from backend.api.ocr import RejectLargeUploads
from backend.api.ocr import router as ocr_router
from backend.core.pseudonym import check_secret


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # 项目根 .env（D-010：LLM_MODEL / OPENAI_* 等）在 app 启动期加载——先于任何请求处理。
    # 不放模块导入期：import backend.main 时 load_dotenv 会把 .env 灌进 os.environ，
    # 污染 pytest 收集阶段（LLM_MODEL 跨 test 泄漏 → cache key 漂移 → flaky）。
    # agents 在「请求期」才读 os.environ（resolve_llm_model / create_openai_client），
    # 故启动期加载足够，且与生产 uvicorn 行为一致。.env 已 gitignore，永不入库。
    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
    check_secret()
    get_case_repository().sweep()
    yield


app = FastAPI(title="Prompt2Insight API", lifespan=lifespan)


@app.exception_handler(RequestValidationError)
async def refuse_bad_request(_request: Request, _error: RequestValidationError) -> JSONResponse:
    """自带的回答会把收到的内容写回去：里面可能有原号，也可能有半个表情，写不成 UTF-8 就变成 500。"""
    return JSONResponse({"detail": "提交的内容格式不对，请检查后再试"}, status_code=422)


# 加在 CORS 里面，这样拒绝的回答也带跨域头，浏览器读得到原因
app.add_middleware(RejectLargeUploads)
# 开发期放开本机任意端口：Vite 5173 被占时会回退 5174/5175…，写死端口会漏。
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"http://localhost:\d+",
    # 前端直连别的端口时，也要带上认访客的 cookie
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(analyze_router)
app.include_router(cases_router)
app.include_router(collectors_router)
app.include_router(health_router)
app.include_router(lexicon_router)
app.include_router(ocr_router)
