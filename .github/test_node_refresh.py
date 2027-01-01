import os
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import node_refresh as update


class ReleaseTest(unittest.TestCase):
    def test_select_latest_supported_stable_lts(self):
        def entry(v, lts="Krypton"):
            return {"version": "v" + v, "lts": lts, "files": ["linux-x64"]}
        releases = [entry("24.9.0"), entry("24.10.0"), entry("24.11.0", False),
                    entry("24.11.0-rc.1"), entry("26.0.0")]
        self.assertEqual(update.latest("24.9.0", releases), "24.10.0")
        self.assertEqual(update.latest("24.10.0", releases), "24.10.0")
        with self.assertRaises(ValueError):
            update.latest("24.8.0", releases)

    def test_reject_untrusted_keyring(self):
        with patch.object(update, "read", return_value=b"wrong"), self.assertRaises(ValueError):
            update.verify("24.10.0")

    def test_reject_invalid_targets_before_api_access(self):
        with patch.object(update, "api") as api:
            for version in ("24.9.0", "24.8.0", "26.0.0", "24.10.0\n", "24.10.0/main"):
                with self.assertRaises(ValueError):
                    update.propose("24.9.0", version)
            api.assert_not_called()


@patch.dict(os.environ, GITHUB_SHA="a" * 40, GITHUB_REPOSITORY="tatotux/example")
class ProposalTest(unittest.TestCase):
    @patch.object(update, "api")
    def test_one_file_and_new_ref_only(self, api):
        api.side_effect = [{"object": {"sha": "a" * 40}}, {"tree": {"sha": "base"}},
                           {"sha": "tree"}, HTTPError("", 404, "", None, None),
                           {"sha": "commit"}, {}]
        link = update.propose("24.9.0", "24.10.0")
        self.assertIn("/compare/main...maintenance/node-24.10.0-aaaaaaaaaa?", link)
        self.assertEqual(api.call_args_list[2].args, ("trees", {"base_tree": "base", "tree": [
            {"path": ".node-version", "type": "blob", "mode": "100644", "content": "24.10.0\n"}]}))
        self.assertEqual(api.call_args.args, ("refs", {
            "ref": "refs/heads/maintenance/node-24.10.0-aaaaaaaaaa", "sha": "commit"}))

    @patch.object(update, "api")
    def test_skip_matching_branch_and_reject_modified_branch(self, api):
        for tree in ("expected", "modified"):
            api.reset_mock()
            api.side_effect = [{"object": {"sha": "a" * 40}}, {"tree": {"sha": "base"}},
                               {"sha": "expected"}, {"object": {"sha": "existing"}},
                               {"tree": {"sha": tree}, "parents": [{"sha": "a" * 40}]}]
            if tree == "expected":
                self.assertIn("quick_pull=1", update.propose("24.9.0", "24.10.0"))
            else:
                with self.assertRaises(ValueError):
                    update.propose("24.9.0", "24.10.0")
            self.assertEqual(api.call_count, 5)

    @patch.object(update, "api")
    def test_fail_closed_if_main_moved(self, api):
        api.return_value = {"object": {"sha": "b" * 40}}
        with self.assertRaises(ValueError):
            update.propose("24.9.0", "24.10.0")
        api.assert_called_once_with("ref/heads/main")


if __name__ == "__main__":
    unittest.main()
