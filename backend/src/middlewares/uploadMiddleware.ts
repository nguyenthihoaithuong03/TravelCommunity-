import multer from "multer";

const storage = multer.memoryStorage();

const imageFilter: multer.Options["fileFilter"] = (
  _req,
  file,
  callback
) => {
  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp",
  ];

  if (!allowedTypes.includes(file.mimetype)) {
    callback(
      new Error(
        "Chỉ chấp nhận ảnh JPG, PNG hoặc WEBP"
      )
    );
    return;
  }

  callback(null, true);
};

const uploadImage = multer({
  storage,
  fileFilter: imageFilter,
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});

export default uploadImage;
// Chat uses the same memory storage, with a separate whitelist and size policy.
export const uploadChatMedia = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 3 },
  fileFilter: (_req, file, callback) => {
    const allowed = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"];
    if (!allowed.includes(file.mimetype)) return callback(new Error("Unsupported chat file type"));
    callback(null, true);
  },
});
