import type { RequestHandler } from "express";
import { Readable } from "node:stream";
import cloudinary from "../config/cloudinary.js";

export const parseTripPayload: RequestHandler = (req, res, next) => {
  if (!req.is("multipart/form-data")) return next();
  try {
    const body: unknown = JSON.parse(req.body.payload);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    req.body = body;
    next();
  } catch { res.status(400).json({ success: false, message: "Invalid trip payload" }); }
};
export function uploadTripImage(file: Express.Multer.File): Promise<string> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({ folder: "travel-community/trips", resource_type: "image" }, (error, result) => {
      if (error || !result) return reject(error || new Error("Image upload failed"));
      resolve(result.secure_url);
    });
    Readable.from(file.buffer).pipe(stream);
  });
}
