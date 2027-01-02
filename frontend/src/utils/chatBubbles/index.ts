/**
 * 从聊天截图里把每个气泡找出来，裁成白底黑字的小图，打成一个多页 TIFF。
 *
 * 为什么不把整张图直接交给 Tesseract：它会把头像、昵称、左右两栏搅在一起，
 * 深色模式和蓝底白字也认不好。先找到气泡，一页只放一条消息，认准的字多得多；
 * 头像、昵称、群名也因此不用离开用户的电脑。
 *
 * 这个文件夹里只做计算，不碰 DOM，方便在 vitest 里用手写的像素测。
 */

export { findBubbles } from './find';
export { missedInk, splitPicture, toPictureBox, wholeCharacters, type SplitPicture } from './pages';
export { toTiff } from './tiff';
export type { Box, Bubble, GrayPage, Pixels } from './types';
