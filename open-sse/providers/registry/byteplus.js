export default {
  id: "byteplus",
  priority: 70,
  alias: "byteplus",
  aliases: [
    "bpm",
  ],
  uiAlias: "bpm",
  display: {
    name: "BytePlus ModelArk",
    icon: "cloud",
    color: "#2563EB",
    textIcon: "BP",
    website: "https://console.byteplus.com/ark",
    notice: {
      text: "Free credits for new accounts. Activate models in the Ark Console (free), then use the standard /api/v3 endpoint. Seed 2.0, DeepSeek V4, GLM 5.x.",
      apiKeyUrl: "https://console.byteplus.com/ark/region:ark+ap-southeast-1/apiKey",
    },
  },
  category: "freeTier",
  transport: {
    baseUrl: "https://ark.ap-southeast.bytepluses.com/api/v3/chat/completions",
    headers: {},
  },
  models: [
    { id: "seed-2-0-pro-260328", name: "Seed 2.0 Pro" },
    { id: "seed-2-0-code-preview-260328", name: "Seed 2.0 Code Preview" },
    { id: "seed-2-0-lite-260428", name: "Seed 2.0 Lite" },
    { id: "seed-2-0-mini-260428", name: "Seed 2.0 Mini" },
    { id: "deepseek-v4-pro-ga-260813", name: "DeepSeek V4 Pro" },
    { id: "deepseek-v4-flash-ga-260731", name: "DeepSeek V4 Flash" },
    { id: "deepseek-v4-1-flash-261017", name: "DeepSeek V4.1 Flash" },
    { id: "glm-5-3-flash-260828", name: "GLM 5.3 Flash" },
    { id: "glm-5-2-260617", name: "GLM 5.2" },
  ],
  serviceKinds: ["llm"],
};
