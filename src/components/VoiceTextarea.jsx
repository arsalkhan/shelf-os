import { useEffect, useRef, useState } from 'react';
import { IconMicrophone, IconPlayerStopFilled } from '@tabler/icons-react';

function recognitionConstructor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function appendTranscript(current, transcript) {
  const spoken = String(transcript || '').trim();
  if (!spoken) return current;
  const separator = current && !/\s$/.test(current) ? ' ' : '';
  return `${current}${separator}${spoken}`;
}

function errorMessage(error) {
  if (error === 'not-allowed' || error === 'service-not-allowed') return 'Microphone permission was denied.';
  if (error === 'audio-capture') return 'No microphone was found.';
  if (error === 'network') return 'Speech service is unavailable.';
  if (error === 'no-speech') return 'No speech was detected.';
  return 'Dictation stopped unexpectedly.';
}

export default function VoiceTextarea({
  value,
  onValueChange,
  onDictationEnd,
  className = '',
  ...textareaProps
}) {
  const recognitionRef = useRef(null);
  const valueRef = useRef(value || '');
  const onValueChangeRef = useRef(onValueChange);
  const onDictationEndRef = useRef(onDictationEnd);
  const hadErrorRef = useRef(false);
  const didTranscribeRef = useRef(false);
  const supported = Boolean(recognitionConstructor());
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [message, setMessage] = useState(supported ? '' : 'Voice dictation is unavailable in this browser.');

  useEffect(() => {
    valueRef.current = value || '';
    onValueChangeRef.current = onValueChange;
    onDictationEndRef.current = onDictationEnd;
  }, [onDictationEnd, onValueChange, value]);

  useEffect(() => () => {
    const recognition = recognitionRef.current;
    if (recognition) {
      recognition.onend = null;
      recognition.stop();
    }
  }, []);

  function stopDictation() {
    recognitionRef.current?.stop();
  }

  function startDictation() {
    const Recognition = recognitionConstructor();
    if (!Recognition) {
      setMessage('Voice dictation is not supported in this browser.');
      return;
    }

    const recognition = new Recognition();
    recognitionRef.current = recognition;
    hadErrorRef.current = false;
    didTranscribeRef.current = false;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || 'en-US';

    recognition.onstart = () => {
      setListening(true);
      setInterim('');
      setMessage('Listening…');
    };
    recognition.onresult = (event) => {
      let finalText = '';
      let interimText = '';
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const transcript = event.results[index][0]?.transcript || '';
        if (event.results[index].isFinal) finalText += transcript;
        else interimText += transcript;
      }
      if (finalText.trim()) {
        const nextValue = appendTranscript(valueRef.current, finalText);
        didTranscribeRef.current = true;
        valueRef.current = nextValue;
        onValueChangeRef.current?.(nextValue);
      }
      setInterim(interimText.trim());
    };
    recognition.onerror = (event) => {
      hadErrorRef.current = true;
      setMessage(errorMessage(event.error));
      setInterim('');
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
      setInterim('');
      if (didTranscribeRef.current) {
        setMessage(hadErrorRef.current ? 'Partial dictation added and saved.' : 'Dictation added and saved.');
        onDictationEndRef.current?.(valueRef.current);
      }
    };

    try {
      recognition.start();
    } catch {
      setMessage('Could not start voice dictation.');
    }
  }

  return (
    <div className={`voice-answer ${listening ? 'is-listening' : ''} ${className}`.trim()}>
      <textarea
        {...textareaProps}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
      />
      <div className="voice-answer-footer">
        <span className="voice-status" role="status" aria-live="polite">
          {interim || message}
        </span>
        <button
          type="button"
          className="voice-button focus-ring"
          onClick={listening ? stopDictation : startDictation}
          disabled={!supported}
          aria-label={listening ? 'Stop voice dictation' : 'Start voice dictation'}
          aria-pressed={listening}
          title={supported ? (listening ? 'Stop dictation' : 'Dictate answer') : 'Voice dictation is not supported in this browser'}
        >
          {listening ? <IconPlayerStopFilled size={15} /> : <IconMicrophone size={18} stroke={1.7} />}
          <span>{listening ? 'Stop' : 'Speak'}</span>
        </button>
      </div>
    </div>
  );
}
