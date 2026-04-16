import { useEffect, useMemo, useRef, useState } from 'react';
import './AIAssistant.css';
import { requestInformationalAssistant } from '../lib/aiAssistantApi';

const QUICK_PROMPTS = [
  'What documents do I need for affidavit of loss?',
  'How does consultation booking work in BatasMo?',
  'What are common steps in filing a small claims case?',
  'What can I prepare before a legal consultation?',
];

const STARTER_MESSAGE =
  'Hello. I am the BatasMo Informational Assistant. I can help with general legal process information and platform guidance. I cannot provide legal advice for your specific case.';

const resolveAssistantFailureMessage = (error) => {
  const raw = String(error?.message || '').trim();
  const normalized = raw.toLowerCase();

  if (
    normalized.includes('unsupported jwt algorithm') ||
    normalized.includes('unsupported token algorithm')
  ) {
    return 'AI assistant is temporarily unavailable. Please try again in a few minutes.';
  }

  if (
    normalized.includes('session') ||
    normalized.includes('jwt') ||
    normalized.includes('unauthorized') ||
    normalized.includes('401')
  ) {
    return 'Session expired, please refresh and sign in again.';
  }

  return raw || 'I could not process your request right now. Please try again in a moment.';
};

const createMessage = (role, text) => ({
  id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
  role,
  text,
});

function AIAssistant({ onNavigate }) {
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [messages, setMessages] = useState(() => [createMessage('assistant', STARTER_MESSAGE)]);
  const endRef = useRef(null);

  const history = useMemo(
    () =>
      messages
        .slice(-12)
        .map((message) => ({
          role: message.role,
          content: message.text,
        })),
    [messages],
  );

  useEffect(() => {
    const handle = requestAnimationFrame(() => {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    });

    return () => cancelAnimationFrame(handle);
  }, [messages, isSending]);

  const sendPrompt = async (prompt) => {
    const userPrompt = String(prompt || '').trim();
    if (!userPrompt || isSending) return;

    const userMessage = createMessage('user', userPrompt);
    const nextHistory = [...history, { role: 'user', content: userPrompt }].slice(-12);

    setInput('');
    setIsSending(true);
    setMessages((prev) => [...prev, userMessage]);

    try {
      const response = await requestInformationalAssistant({
        message: userPrompt,
        history: nextHistory,
      });

      setMessages((prev) => [...prev, createMessage('assistant', response.reply)]);
    } catch (sendError) {
      setMessages((prev) => [...prev, createMessage('assistant', resolveAssistantFailureMessage(sendError))]);
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    await sendPrompt(input);
  };

  return (
    <section className="ai-assistant-page">
      <header className="ai-assistant-header">
        <div>
          <h2>BatasMo Informational AI</h2>
          <p>
            This assistant gives general legal information only. For case-specific advice,
            book a licensed attorney consultation.
          </p>
        </div>
        <button
          type="button"
          className="ai-assistant-book-btn"
          onClick={() => onNavigate('book-appointment')}
        >
          Book Consultation
        </button>
      </header>

      <div className="ai-assistant-prompts">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="ai-assistant-prompt-chip"
            onClick={() => sendPrompt(prompt)}
            disabled={isSending}
          >
            {prompt}
          </button>
        ))}
      </div>

      <div className="ai-assistant-chat-card">
        <div className="ai-assistant-chat-log" aria-live="polite">
          {messages.map((message) => (
            <article
              key={message.id}
              className={`ai-assistant-message ai-assistant-message--${message.role}`}
            >
              <p>{message.text}</p>
            </article>
          ))}

          {isSending ? (
            <article className="ai-assistant-message ai-assistant-message--assistant">
              <p>Thinking...</p>
            </article>
          ) : null}

          <div ref={endRef} />
        </div>

        <form className="ai-assistant-input-wrap" onSubmit={handleSubmit}>
          <input
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Ask about legal processes, requirements, or BatasMo services"
            disabled={isSending}
            maxLength={2000}
          />
          <button type="submit" disabled={isSending || !input.trim()}>
            {isSending ? 'Sending...' : 'Send'}
          </button>
        </form>
      </div>
    </section>
  );
}

export default AIAssistant;
