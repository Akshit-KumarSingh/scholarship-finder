// Admin endpoints. The server checks admin/superadmin on every one of these;
// nothing here is protection, it's just how the dashboard talks to the server.
import { get, post, put, patch, del, postFormWithProgress } from "./httpClient.js";

const S = "/api/admin/schemes";

export const getOverview = () => get("/api/admin/overview");
export const listUploads = () => get(S).then((r) => r.uploads);
export const getUpload = (id) => get(`${S}/${id}`).then((r) => r.upload);

/** onProgress(0..100) is called while the file is being sent. */
export const uploadScheme = (formData, onProgress) => postFormWithProgress(`${S}/upload`, formData, onProgress).then((r) => r.upload);

export const saveReview = (id, rev, decisions, meta) => put(`${S}/${id}/review`, { rev, decisions, meta }).then((r) => r.upload);
export const approveScheme = (id) => post(`${S}/${id}/approve`).then((r) => r.upload);
export const rejectScheme = (id, reason) => post(`${S}/${id}/reject`, { reason }).then((r) => r.upload);
export const retryExtraction = (id) => post(`${S}/${id}/retry-extraction`).then((r) => r.upload);
export const retryIngest = (id) => post(`${S}/${id}/ingest`).then((r) => r.upload);
export const reopenScheme = (id) => post(`${S}/${id}/reopen`).then((r) => r.upload);
export const deleteScheme = (id) => del(`${S}/${id}`);
export const pdfUrl = (id) => `${import.meta.env.VITE_API_URL || ""}${S}/${id}/pdf`;

export const listUsers = () => get("/api/admin/users").then((r) => r.users);
export const setUserRole = (id, role) => patch(`/api/admin/users/${id}/role`, { role }).then((r) => r.user);
