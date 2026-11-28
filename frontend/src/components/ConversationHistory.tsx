export type Message = {
  role: "user" | "assistant";
  content: string;
};

export const conversationHistory: Message[] = [];

export function addMessage(message: Message) {
  conversationHistory.push(message);
}

export function clearHistory() {
  conversationHistory.length = 0;
}

export function getHistory() {
  return conversationHistory;
}