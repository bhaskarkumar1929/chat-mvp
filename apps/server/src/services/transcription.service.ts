import { whisperAudioFromWav } from "./wav-audio";

export type TranscriptionService = {
  transcribe(audio: Buffer, language: string): Promise<string>;
};

type WhisperPipeline = (
  audio: Float32Array,
  options?: { language?: string; task?: string },
) => Promise<{ text?: string } | Array<{ text?: string }>>;

let transcriptionService: TranscriptionService = createDefaultTranscriptionService();
let whisperPipeline: Promise<WhisperPipeline> | null = null;

export function getTranscriptionService(): TranscriptionService {
  return transcriptionService;
}

export function setTranscriptionService(service: TranscriptionService): void {
  transcriptionService = service;
}

export function resetTranscriptionService(): void {
  transcriptionService = createDefaultTranscriptionService();
}

export function whisperLanguage(language: string): string | undefined {
  switch (language) {
    case "hi":
      return "hindi";
    case "en":
      return "english";
    case "es":
      return "spanish";
    case "fr":
      return "french";
    case "de":
      return "german";
    case "pt":
      return "portuguese";
    case "ar":
      return "arabic";
    case "bn":
      return "bengali";
    case "ja":
      return "japanese";
    case "ko":
      return "korean";
    case "zh":
      return "chinese";
    case "ta":
      return "tamil";
    case "te":
      return "telugu";
    case "mr":
      return "marathi";
    case "gu":
      return "gujarati";
    case "ur":
      return "urdu";
    default:
      return undefined;
  }
}

function createDefaultTranscriptionService(): TranscriptionService {
  return {
    async transcribe(audio, language) {
      const samples = whisperAudioFromWav(audio);
      const transcriber = await loadWhisper();
      const output = await transcriber(samples, {
        language: whisperLanguage(language),
        task: "transcribe",
      });
      const text = Array.isArray(output) ? output[0]?.text : output.text;
      return text?.trim() ?? "";
    },
  };
}

export async function warmTranscriptionService(): Promise<void> {
  await loadWhisper();
}

async function loadWhisper(): Promise<WhisperPipeline> {
  if (!whisperPipeline) {
    whisperPipeline = (async () => {
      const transformers = await import("@huggingface/transformers");
      const pipeline = await transformers.pipeline("automatic-speech-recognition", "Xenova/whisper-small");
      return pipeline as unknown as WhisperPipeline;
    })();
  }
  return whisperPipeline;
}
