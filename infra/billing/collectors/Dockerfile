# Collector image for the Helias billing raw zone (AWS Lambda, Python 3.14, arm64).
# PyIceberg + pyarrow exceed Lambda's 250 MB zip limit, so this ships as an image.
FROM public.ecr.aws/lambda/python:3.14
COPY --from=ghcr.io/astral-sh/uv:0.12 /uv /bin/uv

COPY pyproject.toml ${LAMBDA_TASK_ROOT}/
COPY src ${LAMBDA_TASK_ROOT}/src
RUN uv pip install --system --no-cache --compile-bytecode ${LAMBDA_TASK_ROOT} \
    && rm -rf ${LAMBDA_TASK_ROOT}/src ${LAMBDA_TASK_ROOT}/pyproject.toml

# Overridden per function (image_config.command).
CMD ["helias_collectors.handler.openai_handler"]
