/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI, Type } from '@google/genai';
import { marked } from 'marked';

// --- DOM Elements ---
const recordButton = document.getElementById('record-button') as HTMLButtonElement;
const recorderStatus = document.getElementById('recorder-status') as HTMLParagraphElement;
const outputContainer = document.getElementById('output') as HTMLDivElement;
const transcriptOutput = document.getElementById('transcript-output') as HTMLDivElement;
const geminiOutput = document.getElementById('gemini-output') as HTMLDivElement;
const inputLanguageSelect = document.getElementById('input-language') as HTMLSelectElement;
const outputLanguageSelect = document.getElementById('output-language') as HTMLSelectElement;

// --- State ---
let isRecording = false;
// FIX: Use 'any' type for the SpeechRecognition instance. This resolves the TypeScript error
// where 'SpeechRecognition' is interpreted as a value (from the const below) instead of a type.
let recognition: any | null = null;
let finalTranscript = '';

// --- Gemini AI Setup ---
const API_KEY = process.env.API_KEY;
if (!API_KEY) {
    recorderStatus.textContent = 'Error: API_KEY is not configured.';
    throw new Error('API_KEY environment variable not set');
}
const ai = new GoogleGenAI({ apiKey: API_KEY });

// --- Speech Recognition Setup ---
// FIX: Cast `window` to `any` to access vendor-prefixed and experimental SpeechRecognition APIs
// without causing TypeScript errors, as they are not on the standard `Window` type.
const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onstart = () => {
    isRecording = true;
    updateUI();
  };
  
  recognition.onresult = (event) => {
    let interimTranscript = '';
    // Rebuild the final transcript from all final results
    finalTranscript = ''; 
    for (let i = 0; i < event.results.length; ++i) {
      const transcriptPart = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalTranscript += transcriptPart;
      } else {
        interimTranscript += transcriptPart;
      }
    }
    transcriptOutput.innerHTML = finalTranscript + `<i style="color:#999;">${interimTranscript}</i>`;
  };

  recognition.onend = () => {
    isRecording = false;
    updateUI();
    // Only analyze if the final transcript has content
    if (finalTranscript.trim()) {
      analyzeTextWithGemini(finalTranscript.trim());
    }
  };

  recognition.onerror = (event) => {
    console.error('Speech recognition error:', event.error);
    recorderStatus.textContent = `Error: ${event.error}. Please try again.`;
    isRecording = false;
    updateUI();
  }

} else {
    recorderStatus.textContent = "Sorry, your browser doesn't support speech recognition.";
    if (recordButton) {
        recordButton.disabled = true;
    }
}


/**
 * Calls the Gemini API to analyze, enhance, and translate the user's speech.
 * @param text The raw transcript from speech recognition.
 */
async function analyzeTextWithGemini(text: string) {
  outputContainer.classList.remove('hidden');
  geminiOutput.classList.add('loading');
  geminiOutput.innerHTML = `<div class="placeholder">Analyzing your speech...</div>`;
  transcriptOutput.innerHTML = text; // Show final clean transcript

  const outputLanguageName = outputLanguageSelect.options[outputLanguageSelect.selectedIndex].text;
  const shouldTranslate = inputLanguageSelect.value !== outputLanguageSelect.value;
  
  let prompt = `You are an expert communication assistant for users with speech disabilities. Your goal is to make their spoken words clear and easy to understand in written form. A user will provide a raw text transcript of their speech, which may lack clear punctuation or intonation.
Your task is to:
1.  Add appropriate punctuation (commas, periods, question marks, etc.) to reflect a natural and clear sentence structure.
2.  Correct any minor grammatical errors.
3.  Analyze the likely tone of the message (e.g., friendly, inquisitive, assertive, happy).`;
  
  if (shouldTranslate) {
    prompt += `\n4. Translate the enhanced text into ${outputLanguageName}.`;
  }
  
  prompt += `\n\nHere is the user's raw transcript: "${text}"`;

  const responseSchema: any = {
    type: Type.OBJECT,
    properties: {
      enhancedText: {
        type: Type.STRING,
        description: 'The corrected and punctuated version of the text in the original language.'
      },
      toneAnalysis: {
        type: Type.STRING,
        description: 'A brief, helpful description of the tone.'
      }
    }
  };
  
  if (shouldTranslate) {
    responseSchema.properties.translatedText = {
      type: Type.STRING,
      description: `The enhanced text translated into ${outputLanguageName}.`
    };
  }


  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: responseSchema
      }
    });

    const jsonString = response.text;
    const result = JSON.parse(jsonString);

    let formattedOutput = `
        <p><strong>Enhanced Text:</strong></p>
        <p>${result.enhancedText}</p>
        <br>
        <p><strong>Tone Analysis:</strong></p>
        <p>${result.toneAnalysis}</p>
    `;

    if (result.translatedText) {
        formattedOutput += `
            <br>
            <p><strong>Translation (${outputLanguageName}):</strong></p>
            <p>${result.translatedText}</p>
        `;
    }

    geminiOutput.classList.remove('loading');
    geminiOutput.innerHTML = await marked.parse(formattedOutput);
  } catch (error) {
    console.error('Error calling Gemini API:', error);
    geminiOutput.innerHTML = `<p style="color:red;">Sorry, there was an error analyzing your speech. Please try again.</p>`;
    geminiOutput.classList.remove('loading');
  }
}

/**
 * Toggles the recording state.
 */
function toggleRecording() {
  if (!recognition) return;
  
  if (isRecording) {
    recognition.stop();
  } else {
    finalTranscript = ''; // Reset transcript for new session
    transcriptOutput.textContent = '';
    geminiOutput.innerHTML = '';
    outputContainer.classList.add('hidden');
    recognition.lang = inputLanguageSelect.value;
    recognition.start();
  }
}

/**
 * Updates the UI based on the current recording state.
 */
function updateUI() {
    if (!recordButton || !recorderStatus) return;
    if (isRecording) {
        recordButton.classList.add('recording');
        recordButton.setAttribute('aria-label', 'Stop recording');
        recorderStatus.textContent = 'Listening... Tap the microphone to stop.';
    } else {
        recordButton.classList.remove('recording');
        recordButton.setAttribute('aria-label', 'Start recording');
        recorderStatus.textContent = 'Tap the microphone to start speaking';
    }
}

// --- Main ---
if (recordButton) {
    recordButton.addEventListener('click', toggleRecording);
}
