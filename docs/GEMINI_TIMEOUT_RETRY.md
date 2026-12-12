# Gemini generation timeout fix

The seed-generation stage now bounds each Gemini model request, continues to fallback models after a timeout, and uses a smaller output budget for resumable seed scripts. This prevents a single slow model request from holding the Vercel preparation function until the cloud runner times out.
