import { post } from "./httpClient.js";

// POST /api/eligibility — exact rule checks against the scheme list.
export const checkEligibility = (profile) => post("/api/eligibility", profile);
