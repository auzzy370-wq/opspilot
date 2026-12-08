// Tests use TEST_DATABASE_URL when set, otherwise DATABASE_URL.
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.OPENAI_API_KEY = ""; // force the deterministic rules triage in tests
