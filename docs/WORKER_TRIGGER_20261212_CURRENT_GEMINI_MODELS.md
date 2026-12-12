# Production retry

Run one real cloud-worker cycle using the supported free-tier Gemini model fallback chain: configured current model, Gemini 3.1 Flash-Lite, then Gemini 3.8 Flash. Retired Gemini 2.5 model IDs must not be used. The API request uses supported thinking configuration and bounded timeouts. Verify the resulting job and YouTube state before reporting success.
