"""Keep the canonical parallel-work contract complete and discoverable."""
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / "docs" / "operations" / "parallel-agent-workflow.md"


class AgentWorkflowDocumentationTests(unittest.TestCase):
    def test_agent_instructions_link_to_the_workflow(self):
        relative = WORKFLOW.relative_to(ROOT).as_posix()
        self.assertIn(f"]({relative})", (ROOT / "AGENTS.md").read_text(encoding="utf-8"))
        self.assertTrue(WORKFLOW.is_file())


if __name__ == "__main__":
    unittest.main()
