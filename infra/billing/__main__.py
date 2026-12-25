"""Helias billing lakehouse on AWS: every provider's usage and cost, landing -> bronze -> silver -> gold.

components/lake.py         landing bucket (originals) + S3 Tables bucket, namespaces bronze / silver / gold
components/cur_export.py   CUR 2.0 Data Export, written natively to landing/aws/cur
components/collectors.py   collector image + Lambdas: OpenAI, Claude, GCP every 5 minutes; CUR on arrival
components/azure_focus.py  Azure cost export -> Event Grid webhook -> load-azure-focus
components/analytics.py    Glue s3tablescatalog (IAM access control), Athena workgroup + results bucket
components/medallion.py    dimension data from the registry and stacks, saved gold queries
components/alerts.py       SNS topic + CloudWatch alarms (errors, dead letters, data quality, freshness)
"""

from components import alerts, analytics, azure_focus, collectors, cur_export, lake, medallion

raw_zone = lake.build()
athena = analytics.build()
medallion.build(raw_zone)
cur_export.build(raw_zone)
azure = azure_focus.source()
functions, dlq = collectors.build(raw_zone, azure, athena)
azure_focus.wire(azure, functions[azure_focus.FUNCTION])
alerts.build(functions, dlq)
