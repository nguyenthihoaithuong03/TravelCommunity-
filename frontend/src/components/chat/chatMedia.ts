export const stickers = ["travel-wave", "travel-mountain", "travel-heart"] as const;
export const stickerUrl = (id: string) => stickers.some(item => item === id) ? "/stickers/" + id + ".svg" : undefined;
export const reactions = ["👍", "❤️", "😂", "😮", "😢", "😡"];
export const emojis = ["😀", "😂", "❤️", "😍", "🥰", "😭", "😎", "👍", "🎉", "✈️", "🌍", "🏖️", "🍜"];
