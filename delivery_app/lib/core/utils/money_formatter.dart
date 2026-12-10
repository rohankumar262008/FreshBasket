String formatPaise(int paise) {
  final sign = paise < 0 ? '-' : '';
  final abs = paise.abs();
  final rupees = abs ~/ 100;
  final rem = abs % 100;
  return '$sign\u20B9$rupees.${rem.toString().padLeft(2, '0')}';
}
