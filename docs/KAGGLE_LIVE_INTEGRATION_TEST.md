# Kaggle live integration test

This record triggers the existing Cloud video worker through its documented `[run-worker]` push condition. The worker collects public Kaggle dataset metadata when the optional GitHub Actions secret is present, passes the metadata to the automation preparation API, and continues through the existing video pipeline. No dataset files are downloaded.
