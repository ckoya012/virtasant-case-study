"""Collectors for the Helias billing raw zone.

Each collector pulls one provider's usage and cost data, lands the raw response
in S3 (landing zone) and upserts typed rows into an Iceberg table in S3 Tables
(namespace `raw`).
"""
