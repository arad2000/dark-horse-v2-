"""AI counseling via Cloudflare Workers AI — Dark Horse philosophy.

Modes:
  main         → personalized M/S/V + archetype counseling
  alternatives → alternative paths counseling
"""
from __future__ import annotations

import os
import re
from typing import Any

import httpx
from fastapi import HTTPException

DEFAULT_MODEL = "@cf/meta/llama-4-scout-17b-16e-instruct"


def _cfg() -> tuple[str, str, str]:
    account = (os.getenv("CF_ACCOUNT_ID") or "").strip()
    token = (os.getenv("CF_API_TOKEN") or "").strip()
    model = (os.getenv("CF_AI_MODEL") or DEFAULT_MODEL).strip()
    if not account or not token:
        raise HTTPException(
            status_code=503,
            detail="سرویس توضیح مشاوره‌ای هنوز پیکربندی نشده است.",
        )
    return account, token, model


def _pct(val: Any) -> str:
    try:
        n = float(val)
        if n <= 1:
            n *= 100
        return f"{n:.0f}"
    except Exception:
        return "—"


def _result_name(result: dict[str, Any]) -> str:
    for key in ("name", "title", "major_name_fa", "branch_name_fa"):
        value = result.get(key)
        if value:
            return str(value).strip()
    return "نامشخص"


def _result_percentages(result: dict[str, Any]) -> str:
    fit = result.get("individuality_fit")
    if not isinstance(fit, dict):
        fit = {}

    components: dict[str, Any] = {}
    for source in (
        fit.get("raw_components"),
        fit.get("avg_components"),
        result.get("raw_components"),
        result.get("avg_components"),
    ):
        if isinstance(source, dict):
            components.update(source)

    score = None
    for source in (result, fit):
        for key in ("fit_score", "score", "average_score"):
            if source.get(key) is not None:
                score = source[key]
                break
        if score is not None:
            break

    parts = []
    if score is not None:
        parts.append(f"همخوانی: {_pct(score)}٪")
    for key, label in (("m_score", "M"), ("s_score", "S"), ("v_score", "V")):
        value = components.get(key)
        if value is None:
            value = result.get(key)
        if value is None:
            value = fit.get(key)
        if value is not None:
            parts.append(f"{label}: {_pct(value)}٪")
    return " | ".join(parts)


def _result_sparks(result: dict[str, Any]) -> list[str]:
    fit = result.get("individuality_fit")
    if not isinstance(fit, dict):
        fit = {}

    evidence = result.get("evidence")
    if not isinstance(evidence, dict):
        evidence = {}
    fit_evidence = fit.get("evidence")
    if not isinstance(fit_evidence, dict):
        fit_evidence = {}

    raw_sparks: list[Any] = []
    for source in (result, evidence, fit_evidence):
        values = source.get("micro_motives_matched")
        if isinstance(values, list):
            raw_sparks.extend(values)
        elif isinstance(values, str) and values.strip():
            raw_sparks.append(values)

    sparks = []
    seen = set()
    for item in raw_sparks:
        if isinstance(item, dict):
            value = (
                item.get("description")
                or item.get("name")
                or item.get("title")
                or item.get("code")
            )
        else:
            value = item
        text = re.sub(r"\s+", " ", str(value or "")).strip()
        if text and text not in seen:
            seen.add(text)
            sparks.append(text)
        if len(sparks) >= 12:
            break
    return sparks


_COUNSELING_EVIDENCE_RULES = """قواعد قطعی شواهد:
- امتیاز را دوباره حساب نکن و عدد یا درصد تازه نساز؛ فقط درصدهای داده‌شده برای همان نتیجه را از ورودی بازگو کن.
- برای هر نتیجه فقط نام همان رشته یا شاخه، درصدهای همان نتیجه و جرقه‌هایی را بگو که در شواهد همان نتیجه آمده‌اند؛ جرقه‌های فهرست کلی کاربر یا نتیجه‌ای دیگر را به آن نسبت نده.
- اگر کهن‌الگو یا منبع رضایت در ورودی آمده است، فقط آن را وصف همان رشته یا شاخه بدان؛ آن را ویژگی، تجربه یا احساس دانش‌آموز نخوان.
- مهارت، استعداد، موفقیت، رضایت شخصی یا آینده را تضمین یا اختراع نکن.
- اگر داده برای ادعایی شاهد ندارد، نگو که وجود دارد. اگر برای همین نتیجه جرقه‌ای در شواهد ثبت نشده، دربارهٔ جرقهٔ نامرتبط توضیح نساز."""


def _build_main_prompt(profile: dict[str, Any], top_results: list[Any], journey_type: str) -> tuple[str, str]:
    system = """تو مشاور هدایت تحصیلی در ایران هستی و کاملاً بر فلسفه کتاب «اسب سیاه» (تاد رز) کار می‌کنی.

اصول:
- هر فرد مسیر منحصربه‌فرد دارد
- همخوانی جرقه (انگیزه)، راهبرد و ارزش چارچوبی برای بررسی گزینه‌هاست، نه پیش‌بینی رضایت
- فردیت مهم‌تر از استاندارد کلی است

قوانین:
1) فقط فارسی معیار. بدون واژه انگلیسی/آلمانی/لاتین
2) تکرار نکن
3) برای شاخه دبیرستان، شغل مهندسی دانشگاه نساز
4) لحن گرم، دقیق و واقعی؛ بدون شعار""" + "\n\n" + _COUNSELING_EVIDENCE_RULES

    kind = (journey_type or profile.get("kind") or "majors").lower()
    is_branch = kind in ("branches", "branch")
    kind_fa = "شاخه‌های دبیرستان" if is_branch else "رشته‌های دانشگاهی"

    blocks = []
    for i, r in enumerate((top_results or [])[:4], 1):
        if not isinstance(r, dict):
            blocks.append(
                f"{i}. نام رشته یا شاخه: {r}\n"
                "   - برای همین نتیجه جرقه‌ای در شواهد ثبت نشده؛ دربارهٔ جرقهٔ نامرتبط توضیح نساز."
            )
            continue

        name = _result_name(r)
        percentages = _result_percentages(r)
        heading = f"{i}. {name}"
        if percentages:
            heading += f" ({percentages})"
        fields = [heading]

        sparks = _result_sparks(r)
        if sparks:
            fields.append(f"   - جرقه‌های اصلی همین نتیجه: {'، '.join(sparks)}")
        else:
            fields.append("   - برای همین نتیجه جرقه‌ای در شواهد ثبت نشده؛ دربارهٔ جرقهٔ نامرتبط توضیح نساز.")

        fit = r.get("individuality_fit")
        if not isinstance(fit, dict):
            fit = {}
        archetype = r.get("archetype") or fit.get("archetype") or {}
        if isinstance(archetype, str):
            archetype = {"archetype": archetype}
        if isinstance(archetype, dict):
            archetype_name = archetype.get("archetype")
            if archetype_name and str(archetype_name).strip() not in ("—", "-"):
                fields.append(f"   - کهن‌الگوی ثبت‌شدهٔ این رشته: {archetype_name}")
            fulfillment = (
                r.get("fulfillment_source")
                or fit.get("fulfillment_source")
                or archetype.get("fulfillment_source")
            )
        else:
            fulfillment = r.get("fulfillment_source") or fit.get("fulfillment_source")
        if fulfillment and str(fulfillment).strip() not in ("—", "-"):
            fields.append(f"   - منبع رضایت ثبت‌شده برای این رشته: {fulfillment}")
        blocks.append("\n".join(fields))
    results_txt = "\n".join(blocks) if blocks else "برای هیچ نتیجه‌ای داده ثبت نشده است."

    if is_branch:
        task = """برای هر شاخه جداگانه توضیحی کوتاه و واقع‌بینانه بنویس:
- نام و درصدهای ثبت‌شده را همان‌طور که در داده آمده‌اند بازگو کن.
- جرقه‌ها را فقط در صورت ثبت‌شدن در شواهد همین شاخه نام ببر؛ در غیر این صورت پیوند نساز.
- نکتهٔ واقع‌بینانه را فقط بر پایهٔ داده‌های همان شاخه بنویس.
پایان: جمع‌بندی کوتاه و غیرقطعی برای بررسی شاخه‌ها."""
    else:
        task = """برای هر رشته توضیحی کوتاه و واقع‌بینانه بنویس:
1) درصدهای ثبت‌شده را بدون تغییر بازگو کن و ترکیب عددی تازه نساز.
2) اگر داده دارد، کهن‌الگو و منبع رضایت را فقط وصف همان رشته معرفی کن.
3) ارتباط قابل مشاهدهٔ میان درصدها و جرقه‌های همین نتیجه را در حد شواهد توضیح بده.
4) پیام پایانی کوتاه و واقعی.
حداکثر ۳۵۰ کلمه."""

    user = f"""نوع تحلیل: {kind_fa}

نتایج برتر:
{results_txt}

{task}
فقط فارسی."""
    return system, user


def _build_alt_prompt(profile: dict[str, Any], top_results: list[Any], journey_type: str) -> tuple[str, str]:
    system = """تو مشاور هدایت تحصیلی همدل هستی.
وظیفه: مسیرهای جایگزین ثبت‌شده را واقع‌بینانه و بدون تضعیف مسیر اصلی معرفی کن.
فقط فارسی. بدون واژه غیرفارسی. تکرار نکن.""" + "\n\n" + _COUNSELING_EVIDENCE_RULES

    alt_lines = []
    for r in (top_results or [])[:4]:
        if not isinstance(r, dict):
            continue
        fields = [f"نتیجهٔ اصلی: {_result_name(r)}"]
        percentages = _result_percentages(r)
        if percentages:
            fields.append(f"درصدهای ثبت‌شدهٔ همین نتیجه: {percentages}")

        sparks = _result_sparks(r)
        if sparks:
            fields.append(f"جرقه‌های اصلی همین نتیجه: {'، '.join(sparks)}")
        else:
            fields.append("برای همین نتیجه جرقه‌ای در شواهد ثبت نشده؛ دربارهٔ جرقه‌های نامرتبط توضیح نساز.")

        alternatives = r.get("alternative_paths") or []
        names = []
        for alternative in alternatives[:4]:
            if isinstance(alternative, dict):
                name = (
                    alternative.get("branch_name")
                    or alternative.get("major_name")
                    or alternative.get("name")
                    or ""
                )
            else:
                name = str(alternative)
            if name:
                names.append(str(name))
        if names:
            fields.append(f"مسیرهای جایگزین ثبت‌شده: {'، '.join(names)}")
        else:
            fields.append("برای این نتیجه مسیر جایگزین ثبت‌نشده است.")
        alt_lines.append("\n".join(fields))
    alt_txt = "\n\n".join(alt_lines) if alt_lines else "برای هیچ نتیجه‌ای داده ثبت نشده است."

    kind = (journey_type or "majors").lower()
    kind_fa = "شاخه دبیرستان" if kind in ("branches", "branch") else "رشته دانشگاهی"

    user = f"""نوع: {kind_fa}

اطلاعات نتیجه و مسیرهای جایگزین:
{alt_txt}

بنویس:
1) مسیرهای جایگزین ثبت‌شده را فقط با نام‌های همان داده معرفی کن؛ به آن‌ها امتیاز یا جرقه نسبت نده مگر شواهد همان مسیر صریحاً آمده باشد.
2) آن‌ها را گزینه‌هایی اختیاری و نه اجباری معرفی کن.
3) مسیر اصلی را تضعیف نکن.
4) پایان کوتاه و واقع‌بینانه، بدون وعده.
حداکثر ۲۸۰ کلمه. فقط فارسی."""
    return system, user


async def generate_counseling(
    profile: dict[str, Any],
    top_results: list[Any],
    journey_type: str = "majors",
    mode: str = "main",
) -> str:
    account, token, model = _cfg()
    mode = (mode or "main").strip().lower()
    if mode not in ("main", "alternatives"):
        mode = "main"

    if mode == "alternatives":
        system_prompt, user_content = _build_alt_prompt(profile or {}, top_results or [], journey_type)
        max_tokens = 500
        temperature = 0.65
    else:
        system_prompt, user_content = _build_main_prompt(profile or {}, top_results or [], journey_type)
        max_tokens = 700
        temperature = 0.55

    url = f"https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1/chat/completions"
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_content},
        ],
        "max_tokens": max_tokens,
        "temperature": temperature,
    }

    try:
        async with httpx.AsyncClient(timeout=55.0) as client:
            response = await client.post(url, headers=headers, json=payload)
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="زمان پاسخ مدل زبانی تمام شد. دوباره تلاش کنید.")
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"خطا در ارتباط با مدل زبانی: {e}")

    if response.status_code != 200:
        raise HTTPException(status_code=502, detail=f"خطای سرویس هوش مصنوعی ({response.status_code})")

    data = response.json()
    try:
        text = data["choices"][0]["message"]["content"]
    except Exception:
        text = (
            data.get("result", {}).get("response")
            or data.get("result", {}).get("output_text")
            or ""
        )
    text = (text or "").strip()
    if not text:
        raise HTTPException(status_code=502, detail="پاسخ خالی از مدل زبانی")
    return text
