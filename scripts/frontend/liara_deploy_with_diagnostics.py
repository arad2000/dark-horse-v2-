#!/usr/bin/env python3
"""Run a Liara deployment and retain redacted CLI diagnostics in Actions.

The raw CLI output is captured and redacted before a bounded excerpt is written
to the job summary and a concise, escaped failure annotation. Raw output is never
emitted unredacted, and the CLI exit code is preserved.
"""
from __future__ import annotations

import html
import os
import re
import subprocess
import sys
from urllib.parse import quote, quote_plus

SUMMARY_LIMIT = 16_000


def sanitize_output(output: str, api_token: str) -> str:
    """Remove the configured token and common credential forms from CLI output."""
    if api_token:
        candidates = {api_token, quote(api_token, safe=""), quote_plus(api_token)}
        for candidate in sorted(candidates, key=len, reverse=True):
            if candidate:
                output = output.replace(candidate, "[REDACTED]")

    output = re.sub(
        r"(?i)(authorization\s*[:=]\s*[\"']?bearer\s+)[^\s\"',;}]+",
        r"\1[REDACTED]",
        output,
    )
    output = re.sub(
        r"(?i)(--api-token(?:=|\s+))[^\s\"',;}]+",
        r"\1[REDACTED]",
        output,
    )
    output = re.sub(
        r"(?i)([?&](?:token|api[-_]token|sig|signature)=)[^&\s]+",
        r"\1[REDACTED]",
        output,
    )
    output = re.sub(
        r"(?i)([\"']?api[-_]?token[\"']?\s*[:=]\s*[\"']?)[^\"'\s,;}]+",
        r"\1[REDACTED]",
        output,
    )
    return output


def annotation_excerpt(output: str, limit: int = 1_200) -> str:
    lines = [line.strip() for line in output.splitlines() if line.strip()]
    return "\n".join(lines[-6:])[-limit:] or "Liara CLI returned a nonzero exit code with no output."


def escape_workflow_command_data(value: str) -> str:
    """Escape data so remote text cannot inject additional workflow commands."""
    return value.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def write_failure_summary(output: str, exit_code: int) -> None:
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not summary_path:
        return

    excerpt = output[-SUMMARY_LIMIT:]
    omitted = len(output) - len(excerpt)
    note = f"\n[Earlier output omitted: {omitted} characters.]\n" if omitted > 0 else ""
    commit = os.environ.get("GITHUB_SHA", "unknown")
    summary = (
        "\n## Liara deployment diagnostics\n\n"
        f"- Exit code: `{exit_code}`\n"
        f"- Source commit: `{commit}`\n\n"
        "<details><summary>Redacted CLI output</summary>\n\n"
        f"<pre>{html.escape(note + excerpt)}</pre>\n"
        "</details>\n"
    )
    with open(summary_path, "a", encoding="utf-8") as stream:
        stream.write(summary)


def main(argv: list[str]) -> int:
    api_token = os.environ.get("LIARA_API_TOKEN", "")
    if not api_token:
        print("LIARA_API_TOKEN is not set; refusing to invoke Liara CLI.", file=sys.stderr)
        return 2
    if not argv:
        print("Pass Liara deploy flags after the script name.", file=sys.stderr)
        return 2

    if any(arg == "--api-token" or arg.startswith("--api-token=") for arg in argv):
        print("Do not pass --api-token to this wrapper; it reads LIARA_API_TOKEN from the environment.", file=sys.stderr)
        return 2

    command = ["liara", "deploy", *argv, "--api-token", api_token]
    if "--debug" not in argv:
        command.append("--debug")

    try:
        result = subprocess.run(
            command,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            errors="replace",
            check=False,
        )
    except FileNotFoundError:
        message = "Liara CLI executable was not found on PATH."
        print(message, file=sys.stderr)
        write_failure_summary(message, 127)
        return 127

    safe_output = sanitize_output(result.stdout or "", api_token)
    if result.returncode == 0:
        # CLI output can contain remote build text. Keep it out of workflow-command
        # parsing; a fixed message is enough when deployment succeeds.
        print("Liara deployment command succeeded.")
        return 0

    write_failure_summary(safe_output, result.returncode)
    # Do not echo untrusted CLI output as workflow commands; the redacted output
    # is preserved in the escaped job summary instead.
    detail = escape_workflow_command_data(annotation_excerpt(safe_output))
    print(
        f"::error title=Liara deployment failed::CLI exited with code {result.returncode}; {detail}"
    )
    return result.returncode if 0 < result.returncode < 256 else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
