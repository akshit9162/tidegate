import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from send import handle

APPROVED = {"output": {"to": "ana@example.com", "title": "Re: order 12", "reply": "Billing will reply today."}}

class Send(unittest.TestCase):
    def test_sending_asks_to_check_back_in_a_day(self):
        out = handle(APPROVED, None)
        self.assertEqual(out["sent_to"], "ana@example.com")
        self.assertEqual(out["follow_up"], {"in": "1d", "input": {"check": {"to": "ana@example.com", "subject": "Re: order 12"}}})

    def test_the_follow_up_reports_a_good_outcome_when_they_wrote_back(self):
        out = handle(handle(APPROVED, None)["follow_up"]["input"], {"ana@example.com"})
        self.assertTrue(out["outcome"]["good"])
        self.assertNotIn("follow_up", out)  # one check, no chain

    def test_and_a_bad_one_when_they_did_not(self):
        out = handle({"check": {"to": "ana@example.com", "subject": "Re: order 12"}}, set())
        self.assertFalse(out["outcome"]["good"])

    def test_with_no_inbox_to_read_it_reports_no_outcome(self):
        out = handle({"check": {"to": "ana@example.com", "subject": "Re: order 12"}}, None)
        self.assertNotIn("outcome", out)

if __name__ == "__main__":
    unittest.main()
