import os

# lake.py reads these at import; tests never reach AWS.
os.environ.setdefault("TABLE_BUCKET_ARN", "arn:aws:s3tables:us-east-1:000000000000:bucket/test")
os.environ.setdefault("LANDING_BUCKET", "test-landing")
os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
