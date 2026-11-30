// API LAYER — the only place in the app that knows the server's address
// and how to send HTTP requests. Everything above this layer just calls
// plain functions like checkEligibility(profile).
//
// The address is "" (same site) by default: in development Vite forwards
// /api to the Express server (vite.config.js), and on Vercel a rewrite does
// the same (vercel.json). One site means the login cookie just works.

const BASE = import.meta.env.VITE_API_URL || "";

// The login state (AuthContext) registers here to hear about "you're logged out".
let unauthorizedHandler = () => {};
export const onUnauthorized = (fn) => {
  unauthorizedHandler = fn;
};

/** Error with the server's message, HTTP status and code (e.g. "forbidden"). */
export class ApiError extends Error {
  constructor(message, status, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request(method, path, body, { isForm = false, quiet401 = false } = {}) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: "include", // send the login cookie
      headers: body && !isForm ? { "Content-Type": "application/json" } : undefined,
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new ApiError("Can't reach the server. Is it running?", 0, "network");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Session expired / revoked / logged out elsewhere → back to the login page.
    if (res.status === 401 && !quiet401) unauthorizedHandler();
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.code, data);
  }
  return data;
}

export const get = (path, opts) => request("GET", path, undefined, opts);
export const post = (path, body, opts) => request("POST", path, body, opts);
export const put = (path, body) => request("PUT", path, body);
export const patch = (path, body) => request("PATCH", path, body);
export const del = (path) => request("DELETE", path);
export const postForm = (path, formData) => request("POST", path, formData, { isForm: true });

/**
 * File upload with a progress bar. fetch() can't report upload progress,
 * so this one uses the older XMLHttpRequest. Same errors as request().
 */
export function postFormWithProgress(path, formData, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", BASE + path);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () => reject(new ApiError("Can't reach the server. Is it running?", 0, "network"));
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
      if (xhr.status === 401) unauthorizedHandler();
      reject(new ApiError(data.error || `Upload failed (${xhr.status})`, xhr.status, data.code, data));
    };
    xhr.send(formData);
  });
}

// Raw fetch with errors swallowed — used for "fire and forget" pings.
export const ping = (path) => fetch(BASE + path).catch(() => {});
