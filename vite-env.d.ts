import { GoogleGenAI, Type, Modality } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: import.meta.env.VITE_GEMINI_API_KEY || "" });

export async function generateSpeech(text: string) {
  const model = "gemini-2.5-flash-preview-tts";
  
  try {
    const response = await ai.models.generateContent({
      model,
      contents: [{ parts: [{ text: `Read this text clearly in its appropriate language: ${text}` }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    return base64Audio;
  } catch (error) {
    console.error("Speech generation error:", error);
    return null;
  }
}

export async function translateToSanskrit(text: string) {
  const model = "gemini-3-flash-preview";
  
  const prompt = `
    Detect the language of the following text. 
    Be especially accurate for common languages like English, Hindi, Spanish, French, German, Chinese, and Japanese.
    Translate the text into Sanskrit.
    Provide the response in the following JSON format:
    {
      "detectedLanguage": "Name of the detected language (e.g., 'English', 'Hindi')",
      "sanskritTranslation": "The translation in Sanskrit (Devanagari script)",
      "transliteration": "The Sanskrit translation in IAST transliteration",
      "pronunciationGuide": "A simplified phonetic pronunciation guide (e.g., 'nam-as-tay')",
      "meaning": "A brief explanation of the translation in English",
      "meaningInInputLang": "A brief explanation of the translation in the detected input language"
    }
    
    Text: "${text}"
  `;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        responseMimeType: "application/json",
      },
    });

    const result = JSON.parse(response.text || "{}");
    return result;
  } catch (error) {
    console.error("Translation error:", error);
    throw error;
  }
}

export async function generateWordOfTheDay() {
  const model = "gemini-3-flash-preview";
  const prompt = `
    Generate a unique Sanskrit "Word of the Day".
    Provide it in JSON format:
    {
      "sanskritWord": "The word in Devanagari",
      "correctTranslation": "The primary English translation (lowercase)",
      "transliteration": "IAST transliteration",
      "example": "A short example sentence in Sanskrit with English meaning"
    }
  `;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        responseMimeType: "application/json",
      },
    });
    return JSON.parse(response.text || "{}");
  } catch (error) {
    console.error("Word of the day generation error:", error);
    return null;
  }
}

export async function checkTranslation(userTranslation: string, correctTranslation: string, sanskritWord: string) {
  const model = "gemini-3-flash-preview";
  const prompt = `
    The Sanskrit word is "${sanskritWord}".
    The correct English translation is "${correctTranslation}".
    The user provided a translation: "${userTranslation}".
    
    The user's translation might be in ANY language (English, Hindi, Spanish, etc.).
    Is the user's translation semantically correct for the Sanskrit word "${sanskritWord}"?
    
    Respond in JSON:
    {
      "isCorrect": boolean,
      "feedback": "Short feedback in English, acknowledging the language if it's not English"
    }
  `;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        responseMimeType: "application/json",
      },
    });
    return JSON.parse(response.text || "{}");
  } catch (error) {
    console.error("Translation check error:", error);
    return { isCorrect: false, feedback: "Error checking translation." };
  }
}

export async function detectLanguageCode(text: string): Promise<string> {
  const model = "gemini-3-flash-preview";
  const prompt = `Detect the ISO 639-1 language code for the following text: "${text}". Return only the code (e.g., 'en', 'fr', 'hi').`;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            languageCode: {
              type: Type.STRING,
              description: "The ISO 639-1 language code.",
            },
          },
          required: ["languageCode"],
        },
      },
    });

    const result = JSON.parse(response.text || "{}");
    return result.languageCode || "unknown";
  } catch (error) {
    console.error("Language detection error:", error);
    return "unknown";
  }
}
