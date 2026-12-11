import { Router } from "express";
import { protect } from "../middlewares/authMiddleware.js";
import { translateText, translateTexts, TranslationError } from "../services/translationService.js";

const router = Router();

router.post("/", protect, async (req, res) => {
  const body: unknown = req.body;
  if (typeof body !== "object" || body === null || Array.isArray(body)
      || !("targetLanguage" in body)
      || (body.targetLanguage !== "vi" && body.targetLanguage !== "en")) {
    return res.status(400).json({
      success: false,
      message: 'Expected text or texts[] and targetLanguage ("vi" or "en").',
    });
  }

  const isBatch = "texts" in body;
  let texts: string[];
  if (isBatch) {
    if ("text" in body || !Array.isArray(body.texts)
        || !body.texts.every((value: unknown): value is string => typeof value === "string")) {
      return res.status(400).json({ success: false, message: "Expected texts[] containing only strings." });
    }
    texts = body.texts;
  } else {
    if (!("text" in body) || typeof body.text !== "string") {
      return res.status(400).json({ success: false, message: "Expected text (string)." });
    }
    texts = [body.text];
  }

  if (texts.length > 50 || texts.reduce((total, text) => total + text.length, 0) > 10000) {
    return res.status(400).json({
      success: false,
      message: "Translation input must not exceed 50 texts or 10000 total characters.",
    });
  }

  try {
    if (isBatch) {
      const translations = await translateTexts(texts, body.targetLanguage);
      return res.json({ success: true, translations });
    }
    const translatedText = await translateText(texts[0]!, body.targetLanguage);
    return res.json({ success: true, translatedText });
  } catch (error: unknown) {
    return res.status(error instanceof TranslationError ? error.status : 500).json({
      success: false,
      message: error instanceof TranslationError ? error.message : "Translation failed.",
    });
  }
});

export default router;
