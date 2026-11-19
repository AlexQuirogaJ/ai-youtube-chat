FROM public.ecr.aws/lambda/nodejs:22 AS node
FROM ghcr.io/astral-sh/uv:0.9.4 AS uv
FROM public.ecr.aws/lambda/python:3.13

COPY --from=node /var/lang/bin/node /usr/local/bin/node
COPY --from=uv /uv /bin/uv
ENV UV_PROJECT_ENVIRONMENT=/opt/yt-chat-venv \
    UV_PYTHON_DOWNLOADS=never \
    UV_LINK_MODE=copy
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
ENV PYTHONPATH=/opt/yt-chat-venv/lib/python3.13/site-packages
COPY app/ ./app/
CMD ["app.lambda_handler.handler"]
