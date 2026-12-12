# Production worker verification

This marker requests one real cloud-worker cycle after the Gemini fallback and transient preparation retry changes.

The worker must verify the automation setting, create or resume the current daily job, render the selected long-form or Shorts content, upload to the connected YouTube channel, and record the scheduled publication. Do not mark the run successful when the worker steps are skipped.
