/**
 * Turn a Markdown reply into plain text for the voice, so it doesn't read out
 * symbols like "**" or "#". Keeps the words; drops formatting and URLs.
 */
export function toSpeechText(markdown: string): string {
  return (
    markdown
      // fenced code blocks are not worth reading aloud
      .replace(/```[\s\S]*?```/g, " ")
      // images and links: keep the visible text only
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      // inline code, bold, italics, strikethrough
      .replace(/`([^`]+)`/g, "$1")
      .replace(/(\*\*|__)(.*?)\1/g, "$2")
      .replace(/(\*|_)(.*?)\1/g, "$2")
      .replace(/~~(.*?)~~/g, "$1")
      // headings, quotes, list markers and table pipes at line starts
      .replace(/^\s{0,3}#{1,6}\s+/gm, "")
      .replace(/^\s{0,3}>\s?/gm, "")
      .replace(/^\s*([-*+]|\d+[.)])\s+/gm, "")
      .replace(/^\s*\|?[\s:-]*\|[\s|:-]*$/gm, "")
      .replace(/\|/g, ", ")
      // each line becomes its own sentence so list items aren't run together
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => (/[.!?:;,]$/.test(line) ? line : `${line}.`))
      .join(" ")
  );
}
