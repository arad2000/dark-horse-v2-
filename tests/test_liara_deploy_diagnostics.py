import unittest

from scripts.frontend.liara_deploy_with_diagnostics import (
    annotation_excerpt,
    escape_workflow_command_data,
    sanitize_output,
)


class LiaraDeployDiagnosticsTests(unittest.TestCase):
    def test_redacts_raw_and_encoded_token_forms(self):
        token = "test/token+secret="
        raw = (
            f"Authorization: Bearer {token}\n"
            f"--api-token={token}\n"
            "https://example.invalid/deploy?sig=test%2Ftoken%2Bsecret%3D"
        )

        sanitized = sanitize_output(raw, token)

        self.assertNotIn(token, sanitized)
        self.assertNotIn("test%2Ftoken%2Bsecret%3D", sanitized)
        self.assertIn("Authorization: Bearer [REDACTED]", sanitized)
        self.assertIn("--api-token=[REDACTED]", sanitized)
        self.assertIn("?sig=[REDACTED]", sanitized)

    def test_keeps_useful_liara_error_text(self):
        output = "CODE 428: max_deployment_count_in_day\n"

        self.assertEqual(sanitize_output(output, "secret"), output)

    def test_annotation_escapes_newlines_and_percent_sequences(self):
        excerpt = annotation_excerpt("liara error\n::warning::fake command%\n")

        self.assertEqual(
            escape_workflow_command_data(excerpt),
            "liara error%0A::warning::fake command%25",
        )


if __name__ == "__main__":
    unittest.main()
