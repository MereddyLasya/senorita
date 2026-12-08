import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function useSpeechEngine(
  voiceEnabled: boolean,
  onFinalTranscript: (transcript: string) => void,
  wakeWordEnabled = false,
  wakeWord = 'senorita'
) {
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [speechSupported, setSpeechSupported] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onTranscriptRef = useRef(onFinalTranscript);
  onTranscriptRef.current = onFinalTranscript;
  const wakeRef = useRef({ wakeWordEnabled, wakeWord });
  wakeRef.current = { wakeWordEnabled, wakeWord };

  useEffect(() => {
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    setSpeechSupported(Boolean(Ctor));
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (!voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.02;
      utterance.pitch = 1.02;
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => /samantha|victoria|karen|serena|aria|jenny|google uk english female/i.test(v.name)) ||
        voices.find((v) => v.lang.startsWith('en'));
      if (preferred) utterance.voice = preferred;
      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utterance);
    },
    [voiceEnabled]
  );

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    }
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimText('');
  }, []);

  const startListening = useCallback(() => {
    setMicError(null);
    stopSpeaking();
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setMicError('Browser speech recognition is unavailable; use the command bar below.');
      return;
    }

    if (isListening) {
      stopListening();
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.continuous = wakeRef.current.wakeWordEnabled;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let interim = '';
        let finalStr = '';
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || '';
          if (res.isFinal) {
            finalStr += text + ' ';
          } else {
            interim += text;
          }
        }
        setInterimText(interim.trim());
        const cleaned = finalStr.trim();
        if (cleaned) {
          setInterimText('');
          if (wakeRef.current.wakeWordEnabled) {
            const ww = wakeRef.current.wakeWord.toLowerCase();
            const lower = cleaned.toLowerCase();
            const idx = lower.lastIndexOf(ww);
            if (idx >= 0) {
              const afterWake = cleaned.slice(idx + ww.length).replace(/^[\s,.:]+/, '').trim();
              if (afterWake) {
                onTranscriptRef.current(afterWake);
              }
            }
          } else {
            onTranscriptRef.current(cleaned);
          }
        }
      };

      recognition.onerror = (ev) => {
        if (ev.error === 'not-allowed') {
          setMicError('Microphone permission denied.');
        } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
          setMicError(`Voice capture issue: ${ev.error}`);
        }
        setIsListening(false);
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        if (wakeRef.current.wakeWordEnabled) {
          // Restart passive wake listener cleanly
          try {
            const nextRec = new Ctor();
            nextRec.continuous = true;
            nextRec.interimResults = true;
            nextRec.lang = 'en-US';
            nextRec.onresult = recognition.onresult;
            nextRec.onerror = recognition.onerror;
            nextRec.onend = recognition.onend;
            recognitionRef.current = nextRec;
            nextRec.start();
            setIsListening(true);
            return;
          } catch {
            // fall through
          }
        }
        setIsListening(false);
        setInterimText('');
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
    } catch {
      setMicError('Unable to initialize microphone capture.');
      setIsListening(false);
    }
  }, [isListening, stopListening]);

  return {
    isListening,
    isSpeaking,
    interimText,
    speechSupported,
    micError,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
