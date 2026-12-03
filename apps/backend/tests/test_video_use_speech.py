"""Explicit no-word speech contract; all media and model execution is mocked."""

import copy
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import test_video_use_adapter as adapter_tests
import test_video_use_worker as worker_tests
from video_use import worker
from video_use.alignment import AlignmentError, align_chapter
from video_use.adapter import VideoUseAdapterError, build_edl_payload, run_pinned_adapter
from video_use.adapter_media_tools import _build_alignment_artifacts, _prepare_derived_inputs


SPEECH_FIELDS = ("audioPath", "ttsSpokenText", "audioSha256", "textSha256")


def fixture(root, none_indices=(0,)):
    request, alignment = adapter_tests.VideoUseAdapterTest()._fixtures(root)
    for index in none_indices:
        shot = request["shots"][index]
        for key in SPEECH_FIELDS:
            shot.pop(key)
        shot["speechMode"] = "none"
        alignment["shots"][index] = {
            "shotId": shot["shotId"], "speechMode": "none",
            "durationS": shot["durationUs"] / 1_000_000, "words": [], "sentences": [],
        }
    return request, alignment


class VideoUseSpeechAlignmentTest(unittest.TestCase):
    def test_all_none_has_no_audio_text_or_model_operations(self):
        shots = [{"shotId": "s1", "speechMode": "none", "durationUs": 500_000},
                 {"shotId": "s2", "speechMode": "none", "durationUs": 700_000}]
        loader = Mock(side_effect=AssertionError("model must not load"))
        with patch("video_use.alignment.sha256_file", side_effect=AssertionError("no WAV")), patch(
            "video_use.alignment.sha256_text", side_effect=AssertionError("no text")
        ), patch("video_use.alignment.align_audio_text", side_effect=AssertionError("no alignment model")):
            raw = align_chapter({"projectId": "p", "chapterId": "c", "revision": 1, "shots": shots}, model_loader=loader)
        self.assertEqual(raw["shots"], [
            {"shotId": "s1", "speechMode": "none", "durationS": 0.5, "words": [], "sentences": []},
            {"shotId": "s2", "speechMode": "none", "durationS": 0.7, "words": [], "sentences": []},
        ])
        self.assertNotIn("model", raw)
        self.assertNotIn("tokenizer", raw)
        loader.assert_not_called()

    def test_mixed_alignment_only_calls_spoken_and_preserves_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            request, _ = fixture(Path(tmp))
            request["shots"][1]["speechMode"] = "spoken"
            aligned = {"durationS": 0.7, "words": [], "sentences": []}
            with patch("video_use.alignment.align_audio_text", return_value=aligned) as run:
                raw = align_chapter(request)
            self.assertEqual(run.call_count, 1)
            self.assertEqual([shot["shotId"] for shot in raw["shots"]], ["shot-001", "shot-002"])
            self.assertEqual(raw["shots"][1]["speechMode"], "spoken")
            self.assertIn("model", raw)

    def test_none_rejects_each_present_speech_field_before_operations(self):
        for key in SPEECH_FIELDS:
            for value in (None, "", "retained"):
                with self.subTest(key=key, value=value), self.assertRaises(AlignmentError):
                    align_chapter({"shots": [{"shotId": "s", "speechMode": "none", "durationUs": 1, key: value}]})

    def test_none_duration_requires_positive_safe_integer_number(self):
        for value in (True, False, 0, -1, 1.5, float("nan"), float("inf"), 2**53, "100"):
            with self.subTest(value=value), self.assertRaises(AlignmentError):
                align_chapter({"shots": [{"shotId": "s", "speechMode": "none", "durationUs": value}]})
        self.assertEqual(align_chapter({"shots": [{"shotId": "s", "speechMode": "none", "durationUs": 1.0}]})["shots"][0]["durationS"], 0.000001)

    def test_unknown_modes_and_duplicate_identity_are_rejected(self):
        for value in (None, "", "silent", False, {}):
            with self.subTest(value=value), self.assertRaises(AlignmentError):
                align_chapter({"shots": [{"shotId": "s", "speechMode": value, "durationUs": 1}]})
        shot = {"shotId": "s", "speechMode": "none", "durationUs": 1}
        with self.assertRaises(AlignmentError):
            align_chapter({"shots": [shot, dict(shot)]})


class VideoUseSpeechAdapterTest(unittest.TestCase):
    def test_none_edl_keeps_video_ranges_and_overwrites_stale_transcript(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            request, raw = fixture(root)
            edit = root / "edit"
            (edit / "transcripts").mkdir(parents=True)
            (edit / "transcripts/shot-001.json").write_text('{"words":[{"text":"stale"}]}')
            edl, _ = build_edl_payload(request, raw, edit)
            self.assertEqual([entry["source"] for entry in edl["ranges"]], ["shot-001", "shot-002"])
            self.assertEqual([entry["end"] for entry in edl["ranges"]], [0.5, 0.7])
            self.assertEqual(edl["total_duration_s"], 1.2)
            self.assertEqual(json.loads((edit / "transcripts/shot-001.json").read_text()), {"words": []})
            self.assertEqual(edl["subtitles"], "master.srt")
            self.assertNotIn("quote", edl["ranges"][0])

    def test_all_none_edl_has_no_subtitle_declaration(self):
        with tempfile.TemporaryDirectory() as tmp:
            request, raw = fixture(Path(tmp), (0, 1))
            edl, _ = build_edl_payload(request, raw, Path(tmp) / "edit")
            self.assertNotIn("subtitles", edl)
            self.assertEqual(edl["total_duration_s"], 1.2)

    def test_none_still_validates_source_video_hash(self):
        with tempfile.TemporaryDirectory() as tmp:
            request, raw = fixture(Path(tmp))
            request["shots"][0]["sourceSha256"] = "0" * 64
            with self.assertRaisesRegex(VideoUseAdapterError, "视频 SHA-256"):
                build_edl_payload(request, raw, Path(tmp) / "edit")

    def test_raw_and_request_require_same_unique_identity_and_mode(self):
        with tempfile.TemporaryDirectory() as tmp:
            request, raw = fixture(Path(tmp))
            cases = []
            for side in ("request", "raw"):
                for change in ("duplicate", "missing", "extra"):
                    req, aligned = copy.deepcopy(request), copy.deepcopy(raw)
                    shots = req["shots"] if side == "request" else aligned["shots"]
                    if change == "duplicate":
                        shots.append(copy.deepcopy(shots[0]))
                    elif change == "missing":
                        shots.pop()
                    else:
                        extra = copy.deepcopy(shots[0]); extra["shotId"] = "extra"; shots.append(extra)
                    cases.append((side + change, req, aligned))
            for change, value in (("speechMode", "spoken"), ("speechMode", "silent"), ("words", [{"text": "leak"}]),
                                  ("sentences", [{"text": "leak"}]), ("durationS", 4), ("ttsSpokenText", "leak")):
                req, aligned = copy.deepcopy(request), copy.deepcopy(raw)
                aligned["shots"][0][change] = value
                cases.append((change + repr(value), req, aligned))
            for label, req, aligned in cases:
                with self.subTest(label=label), self.assertRaises((AlignmentError, VideoUseAdapterError)):
                    build_edl_payload(req, aligned, Path(tmp) / "edit")

    def test_none_advances_offset_without_adding_cues(self):
        with tempfile.TemporaryDirectory() as tmp:
            request, raw = fixture(Path(tmp))
            cues, subtitles = _build_alignment_artifacts(request, raw)
            self.assertEqual(len(cues), 1)
            self.assertEqual(cues[0]["shotId"], "shot-002")
            self.assertEqual(cues[0]["startUs"], 500_000)
            self.assertEqual(subtitles[0]["startUs"], 500_000)

    def test_none_never_probes_wav_or_derives_video_and_preserves_fingerprint(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            request, _ = fixture(root, (0, 1))
            def probe(media, *_args, **_kwargs):
                self.assertEqual(media.suffix, ".mp4")
                return 1.0
            with patch("video_use.adapter_shared._probe_media_duration", side_effect=probe) as run, patch(
                "video_use.adapter_media_tools._derive_video_to_audio", side_effect=AssertionError("no derive")
            ):
                effective, derived = _prepare_derived_inputs(request, edit_dir=root / "edit", ffmpeg_path="/ffmpeg", ffprobe_path="/ffprobe", env={}, now_ms=1)
            self.assertEqual(derived, [])
            self.assertEqual(run.call_count, 2)
            self.assertEqual(effective["shots"], request["shots"])
            expected = [{"shotId": shot["shotId"], "sha256": shot["sourceSha256"], "speechMode": "none"} for shot in request["shots"]]
            self.assertEqual(effective["sourceSha256"], hashlib.sha256(json.dumps(expected, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()).hexdigest())

    def test_none_declared_range_cannot_exceed_video_or_trigger_audio_padding(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            request, _ = fixture(root, (0, 1))
            request["derivedInputPolicy"] = "pad-video-to-audio"
            with patch("video_use.adapter_shared._probe_media_duration", return_value=0.1), patch(
                "video_use.adapter_media_tools._derive_video_to_audio", side_effect=AssertionError("no derive")
            ), self.assertRaises(VideoUseAdapterError):
                _prepare_derived_inputs(request, edit_dir=root / "edit", ffmpeg_path="/ffmpeg", ffprobe_path="/ffprobe", env={}, now_ms=1)

    def _execute(self, root, request, raw, streams=None):
        upstream = root / "upstream"
        (upstream / "helpers").mkdir(parents=True)
        for name in ("render.py", "timeline_view.py"):
            (upstream / "helpers" / name).write_text("# mocked helper\n")
        ffmpeg, ffprobe = root / "ffmpeg", root / "ffprobe"
        ffmpeg.write_text("")
        ffprobe.write_text("")
        calls = []
        def helper(_path, args, **_kwargs):
            calls.append(list(args))
            output = Path(args[args.index("-o") + 1])
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_bytes(b"mocked output, not real media")
        with patch("video_use.adapter_shared._run_helper", side_effect=helper), patch(
            "video_use.adapter_shared._probe_output", return_value=(1.2, streams if streams is not None else ["video", "audio"])
        ), patch("video_use.adapter_shared._probe_media_duration", return_value=1.0), patch(
            "video_use.adapter_edl._registry_deps_ready", return_value=False
        ):
            artifact = run_pinned_adapter(request, raw, upstream_root=upstream, ffmpeg_path=str(ffmpeg),
                                          ffprobe_path=str(ffprobe), artifact_path=root / "artifact.json", now_ms=123)
        return artifact, calls

    def test_all_none_preview_skips_subtitles_but_retains_source_audio_policy(self):
        for mode in ("editable-edl", "flat-shot-mp4"):
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                request, raw = fixture(root, (0, 1))
                request["mode"] = mode
                artifact, calls = self._execute(root, request, raw)
                self.assertEqual(artifact["alignment"], [])
                self.assertEqual(artifact["subtitles"], [])
                self.assertFalse(artifact["preview"]["subtitlesBurnedIn"])
                self.assertEqual(artifact["stage"], "awaiting-review")
                self.assertEqual(len(artifact["edl"]), 2)
                for args in (args for args in calls if "--n-frames" not in args):
                    self.assertIn("--no-subtitles", args)
                    self.assertNotIn("--build-subtitles", args)
                    self.assertIn("--no-loudnorm", args)
                    self.assertNotIn("-an", args)

    def test_mixed_preview_still_builds_subtitles_and_offsets_the_spoken_cue(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            request, raw = fixture(root)
            artifact, calls = self._execute(root, request, raw)
            self.assertIn("--build-subtitles", calls[0])
            self.assertNotIn("--no-subtitles", calls[0])
            self.assertTrue(artifact["preview"]["subtitlesBurnedIn"])
            self.assertEqual(artifact["alignment"][0]["startUs"], 500_000)
            self.assertEqual(artifact["subtitles"][0]["shotId"], "shot-002")

    def test_none_does_not_relax_the_existing_output_audio_stream_requirement(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            request, raw = fixture(root, (0, 1))
            with self.assertRaisesRegex(VideoUseAdapterError, "audio stream"):
                self._execute(root, request, raw, ["video"])


class VideoUseSpeechWorkerTest(unittest.TestCase):
    def test_all_none_align_command_writes_authoritative_raw_without_model(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            request, _ = fixture(root, (0, 1))
            source, output = root / "request.json", root / "alignment.json"
            source.write_text(json.dumps(request))
            with patch("video_use.alignment.align_audio_text", side_effect=AssertionError("no model")), patch(
                "video_use.alignment.sha256_file", side_effect=AssertionError("no WAV")
            ):
                self.assertEqual(worker._align(source, output), 0)
            raw = json.loads(output.read_text())
            self.assertEqual(raw["status"], "ready")
            self.assertNotIn("model", raw)
            self.assertEqual([shot["speechMode"] for shot in raw["shots"]], ["none", "none"])

    def test_all_none_run_still_requires_alignment_artifact(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            request, _ = fixture(root, (0, 1))
            upstream = worker_tests.VideoUseWorkerTest()._prepared_upstream(root)
            source, output = root / "request.json", root / "artifact.json"
            source.write_text(json.dumps(request))
            with patch("video_use.worker.run_pinned_adapter", side_effect=AssertionError("alignment is required")) as run:
                self.assertEqual(worker._run(source, output, upstream_root=str(upstream)), 2)
            run.assert_not_called()
            self.assertEqual(json.loads(output.read_text())["code"], "alignment-missing")

