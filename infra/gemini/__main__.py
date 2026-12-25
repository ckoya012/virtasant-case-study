"""Helias on Google AI Studio (Gemini API): the case-study key and one key per Gemini app per env.

components/case_study_key.py   the original key in the "Default Gemini Project"
components/api_keys.py         Helias app keys, in the per-app projects that gcp/ creates
"""

from components import api_keys, case_study_key
from helias.registry import load

registry = load()

case_study_key.build()
api_keys.build(registry)
