// A Safari shortcut receives only the public note's media URL. No network calls.
export const shortcut = String.raw`const note = /^https:\/\/www\.(rednote|xiaohongshu)\.com\/(explore|discovery\/item)\/[a-z0-9]+\/?([?#]|$)/i;
const media = /^https:\/\/(sns-v[0-9]{1,3}(?:-ae)?\.rednotecdn\.com|sns-video-(?:hw|v2)\.xhscdn\.com)\/stream\/[\w/-]+\.mp4(\?[^\s#]*)?$/i;
const links = new Set();
if (note.test(location.href)) {
  const tags = document.head.querySelectorAll('meta[name="og:video"],meta[property="og:video"]');
  for (const tag of tags) {
    if (media.test(tag.content)) links.add(tag.content);
  }
}
completion(links.size === 1 ? [...links][0] : "No public MP4");`;
