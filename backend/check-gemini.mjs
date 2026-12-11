
import "dotenv/config";

const apiKey = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL;

if (!apiKey) {
  console.error("LỖI: Chưa có GEMINI_API_KEY trong .env");
  process.exit(1);
}

if (!model) {
  console.error("LỖI: Chưa có GEMINI_MODEL trong .env");
  process.exit(1);
}

try {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: "Chỉ trả lời một từ: OK",
              },
            ],
          },
        ],
      }),
    }
  );

  const data = await response.json();

  console.log("HTTP Status:", response.status);

  if (response.ok) {
    console.log(
      "Gemini trả lời:",
      data.candidates?.[0]?.content?.parts?.[0]?.text
    );
  } else {
    console.error(
      "Lỗi Gemini:",
      data.error?.message || data
    );
  }
} catch (error) {
  console.error("Lỗi kết nối:", error.message);
}
 