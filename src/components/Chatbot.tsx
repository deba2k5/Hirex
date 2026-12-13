
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MessageSquare, X, Send, Bot, User } from 'lucide-react';

const Chatbot = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([
    { id: 1, text: "Hi! I'm your Hirex assistant. How can I help you today?", sender: 'bot' }
  ]);
  const [inputText, setInputText] = useState('');

  // Ordered: the first keyword found in the question wins.
  const responses: Record<string, string> = {
    'hello': "Hello! Welcome to Hirex. Ask me about the assessment sections, proctoring, your account or reports.",
    'help': "I can help with: 1) the six assessment sections 2) camera and screen-share proctoring 3) your account 4) reports and scores.",
    'camera': "Each section asks for your camera and screen share before it starts. Use Chrome or Edge, allow both, keep your face in view and share your entire screen. Close other apps using the camera first.",
    'proctor': "Proctoring runs during every section: your camera checks that one face is in view and facing the screen, and screen sharing must stay on. Each event is time-stamped in your report.",
    'screen': "When a section starts, choose 'Entire screen' in the share dialog. Stopping the share during the exam is recorded as an integrity event.",
    'coding': "Coding I is two DSA problems; Coding II adds AI-assisted and debugging problems with a limited AI helper. Run the samples, then submit: hidden tests decide your score.",
    'english': "The English Communication section covers listening, reading, grammar and two short speaking recordings, so allow your microphone too.",
    'interview': "The technical interview reads your CV (PDF, TXT or Markdown), then asks spoken questions on your projects, DSA, DBMS and CS fundamentals. You answer by voice.",
    'cv': "Upload a text-based CV (PDF, TXT or Markdown) at the start of the technical interview. Scanned images cannot be read; you can also skip and get general questions.",
    'assessment': "There are six sections: Hard Aptitude, English Communication, AI Literacy & Technical Knowledge, Coding I, Coding II and a voice technical interview. Take them in any order; each has its own timer.",
    'section': "There are six sections: Hard Aptitude, English Communication, AI Literacy & Technical Knowledge, Coding I, Coding II and a voice technical interview. Take them in any order; each has its own timer.",
    'report': "After each section you get a detailed report: score, topic breakdown, question-by-question review and proctoring events. Open 'My reports' any time; you can export it as a PDF.",
    'score': "Scores are calculated on the server from your answers (and hidden tests for coding), so they are the same for identical answers. See 'My reports' for the breakdown.",
    'password': "Passwords can't be reset from the site yet. Ask your recruiter or the Hirex admin to reset your account.",
    'forgot': "Passwords can't be reset from the site yet. Ask your recruiter or the Hirex admin to reset your account.",
    'login': "Sign in with the email and password you used to create your account. New here? Choose 'Take an assessment', then 'Create account'.",
    'account': "Create an account with your name, email, year, department, enrollment number and a password of at least 6 characters.",
    'recruiter': "Recruiters sign in through 'For recruiters' to see live candidates, every report and the proctoring evidence.",
    'default': "I'm here to help! Ask about the assessment sections, proctoring, your account, or reports."
  };

  const handleSendMessage = () => {
    if (!inputText.trim()) return;

    const userMessage = { id: Date.now(), text: inputText, sender: 'user' };
    setMessages(prev => [...prev, userMessage]);

    // Simple keyword-based response
    const lowerInput = inputText.toLowerCase();
    let response = responses.default;
    
    for (const [keyword, res] of Object.entries(responses)) {
      if (lowerInput.includes(keyword)) {
        response = res;
        break;
      }
    }

    setTimeout(() => {
      const botMessage = { id: Date.now() + 1, text: response, sender: 'bot' };
      setMessages(prev => [...prev, botMessage]);
    }, 500);

    setInputText('');
  };

  return (
    <div className="hirex-chatbot">
      {/* Chat Button */}
      <Button
        onClick={() => setIsOpen(true)}
        aria-label="Open help chat"
        className={`fixed bottom-6 right-6 z-50 h-12 w-12 rounded-full border border-white/15 bg-ink-900/80 text-volt shadow-[0_20px_50px_-20px_rgba(0,0,0,.9)] backdrop-blur-xl transition-colors hover:border-volt/60 hover:bg-ink-800 ${isOpen ? 'hidden' : 'flex'} items-center justify-center`}
      >
        <MessageSquare className="w-6 h-6" />
      </Button>

      {/* Chat Window */}
      {isOpen && (
        <Card className="lx-glass fixed bottom-6 right-6 z-50 flex h-[26rem] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-3xl border-white/10 bg-ink-900/90 text-ivory shadow-2xl">
          <CardHeader className="flex flex-row items-center justify-between border-b border-white/10 bg-white/[.04] p-4 text-ivory">
            <div className="flex items-center space-x-2">
              <Bot className="w-5 h-5" />
              <CardTitle className="font-display text-xl font-normal">Hirex assistant</CardTitle>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsOpen(false)}
              className="h-8 w-8 text-ivory hover:bg-white/10 hover:text-ivory"
            >
              <X className="w-4 h-4" />
            </Button>
          </CardHeader>
          
          <CardContent className="flex-1 p-0 flex flex-col">
            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`flex ${message.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`flex items-start space-x-2 max-w-[80%] ${message.sender === 'user' ? 'flex-row-reverse space-x-reverse' : ''}`}>
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center ${message.sender === 'user' ? 'bg-champagne' : 'bg-white/10'}`}>
                      {message.sender === 'user' ? (
                        <User className="w-3 h-3 text-ink-950" />
                      ) : (
                        <Bot className="w-3 h-3 text-champagne" />
                      )}
                    </div>
                    <div className={`px-3 py-2 rounded-2xl text-sm ${
                      message.sender === 'user' 
                        ? 'bg-champagne text-ink-950' 
                        : 'bg-white/[.07] text-ivory/90'
                    }`}>
                      {message.text}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Input */}
            <div className="border-t border-white/10 p-4">
              <div className="flex space-x-2">
                <Input
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Type your message..."
                  className="flex-1 rounded-full border-white/10 bg-white/[.05] text-ivory placeholder:text-white/30"
                  onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
                />
                <Button onClick={handleSendMessage} size="icon" className="lx-btn-gold rounded-full">
                  <Send className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default Chatbot;
