import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: "The Jane Protocol", short_name: "Jane Protocol",
    description: "The complete illustrated book, with physical page turns and saved bookmarks.",
    start_url: "/", scope: "/", display: "standalone",
    background_color: "#eee9df", theme_color: "#eee9df",
    icons: [
      { src: "/icons/book-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/book-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/book-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
