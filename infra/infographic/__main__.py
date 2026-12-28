"""The Helias infographic: one HTML page on S3, public only through CloudFront.

    S3 helias-infographic-<account>   private, versioned; holds index.html
    CloudFront                        https://<id>.cloudfront.net: the link to share

Any upload to the bucket shows at the link straight away, with no invalidation:
  - CloudFront keeps its copy for one second, then asks S3 whether the file changed. S3 answers 304
    when it hasn't, so the page isn't fetched again.
  - Browsers are told `no-cache`: keep a copy, but check it on every visit.
Both are set here and not on the upload, so a file dropped in through the S3 console behaves the same.

The page itself is not a Pulumi resource. `bun run deploy` in infographic/ builds and uploads it.
"""

import json
from typing import Final

import pulumi
import pulumi_aws as aws

NAME: Final = "helias-infographic"
TAGS: Final = {"app-id": "infographic", "team": "ai-platform", "cost-center": "cc-1300", "managed-by": "pulumi"}

account = aws.get_caller_identity().account_id

# --- bucket: private, read only by the distribution below --------------------------------------

bucket = aws.s3.Bucket(NAME, bucket=f"{NAME}-{account}", tags=TAGS)
private = aws.s3.BucketPublicAccessBlock(
    NAME,
    bucket=bucket.id,
    block_public_acls=True,
    block_public_policy=True,
    ignore_public_acls=True,
    restrict_public_buckets=True,
)
# An old version is the way back from a bad upload.
versioning = aws.s3.BucketVersioning(NAME, bucket=bucket.id, versioning_configuration={"status": "Enabled"})
aws.s3.BucketLifecycleConfiguration(
    NAME,
    bucket=bucket.id,
    rules=[
        {
            "id": "expire-old-versions",
            "status": "Enabled",
            "filter": {"prefix": ""},
            "noncurrent_version_expiration": {"noncurrent_days": 90},
        }
    ],
    opts=pulumi.ResourceOptions(depends_on=[versioning]),
)

# --- CloudFront ----------------------------------------------------------------------------------

access = aws.cloudfront.OriginAccessControl(
    NAME,
    name=NAME,
    description="CloudFront reads the infographic bucket",
    origin_access_control_origin_type="s3",
    signing_behavior="always",
    signing_protocol="sigv4",
)
# One second, whatever headers the upload carries. Not zero: CloudFront only compresses what it caches,
# and the page is 1.9 MB.
revalidate = aws.cloudfront.CachePolicy(
    NAME,
    name=f"{NAME}-revalidate",
    comment="Check S3 for a new version after one second",
    min_ttl=1,
    default_ttl=1,
    max_ttl=1,
    parameters_in_cache_key_and_forwarded_to_origin={
        "cookies_config": {"cookie_behavior": "none"},
        "headers_config": {"header_behavior": "none"},
        "query_strings_config": {"query_string_behavior": "none"},
        "enable_accept_encoding_brotli": True,
        "enable_accept_encoding_gzip": True,
    },
)
headers = aws.cloudfront.ResponseHeadersPolicy(
    NAME,
    name=NAME,
    comment="Browsers check for a new version on every visit; search engines leave it out",
    custom_headers_config={
        "items": [
            {"header": "Cache-Control", "value": "no-cache", "override": True},
            {"header": "X-Robots-Tag", "value": "noindex", "override": True},
        ]
    },
)
cdn = aws.cloudfront.Distribution(
    NAME,
    enabled=True,
    comment="Helias AI-spend infographic",
    default_root_object="index.html",
    price_class="PriceClass_100",
    http_version="http2and3",
    is_ipv6_enabled=True,
    origins=[
        {
            "origin_id": "s3",
            "domain_name": bucket.bucket_regional_domain_name,
            "origin_access_control_id": access.id,
        }
    ],
    default_cache_behavior={
        "target_origin_id": "s3",
        "viewer_protocol_policy": "redirect-to-https",
        "allowed_methods": ["GET", "HEAD"],
        "cached_methods": ["GET", "HEAD"],
        "cache_policy_id": revalidate.id,
        "response_headers_policy_id": headers.id,
        "compress": True,
    },
    restrictions={"geo_restriction": {"restriction_type": "none"}},
    viewer_certificate={"cloudfront_default_certificate": True},
    tags=TAGS,
)
aws.s3.BucketPolicy(
    NAME,
    bucket=bucket.id,
    policy=pulumi.Output.all(bucket.arn, cdn.arn).apply(
        lambda arns: json.dumps(
            {
                "Version": "2012-10-17",
                "Statement": [
                    {
                        "Effect": "Allow",
                        "Principal": {"Service": "cloudfront.amazonaws.com"},
                        "Action": "s3:GetObject",
                        "Resource": f"{arns[0]}/*",
                        "Condition": {"StringEquals": {"AWS:SourceArn": arns[1]}},
                    }
                ],
            }
        )
    ),
    opts=pulumi.ResourceOptions(depends_on=[private]),
)

pulumi.export("bucket", bucket.bucket)
pulumi.export("url", pulumi.Output.concat("https://", cdn.domain_name))
