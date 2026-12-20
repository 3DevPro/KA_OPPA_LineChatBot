-- Every listing is now a shop's Surprise Box: the shop packs whatever is left that day.
-- Buyers cannot pick items, so nobody waits for a favourite to be discounted, and slow sellers still go.
-- `orig` is the box's value at normal prices; `descr` says what the box usually holds.
UPDATE listings SET title = 'Surprise Box', descr = 'มักมีครัวซองต์ โฮลวีต และเดนิช 3-5 ชิ้น' WHERE id = 's1';
UPDATE listings SET title = 'Surprise Box', descr = 'มักมีเค้กหรือบราวนี่ 2-3 ชิ้น' WHERE id = 's2';
UPDATE listings SET title = 'Surprise Box', descr = 'มักมีขนมปังปอนด์และปังไส้ 4-5 ชิ้น' WHERE id = 's3';
UPDATE listings SET title = 'Surprise Box', descr = 'มักมีขนมชั้น ตะโก้ ขนมถ้วย 8-10 ชิ้น' WHERE id = 's4';
UPDATE listings SET title = 'Surprise Box', descr = 'มักมีซาวร์โดว์และเบเกิล 2-3 ชิ้น' WHERE id = 's5';
UPDATE listings SET title = 'Surprise Box', descr = 'มักมีแซนด์วิชและครัวซองต์ 2-3 ชิ้น' WHERE id = 's6';
UPDATE listings SET title = 'Surprise Box', descr = 'มักมีทองหยอด ฝอยทอง และขนมหวานรวม' WHERE id = 's7';
UPDATE listings SET title = 'Surprise Box', descr = 'มักมีโดนัทคละรส 5-6 ชิ้น' WHERE id = 's8';
