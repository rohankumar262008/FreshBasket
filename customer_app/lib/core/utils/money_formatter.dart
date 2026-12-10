/// Formats integer paise values returned by the backend into INR display strings.
class MoneyFormatter {
  const MoneyFormatter._();

  static String formatPaise(int paise) {
    final abs = paise.abs();
    final rupees = abs ~/ 100;
    final remPaise = abs % 100;
    final sign = paise < 0 ? '-' : '';
    if (remPaise == 0) {
      return '$sign\u20B9$rupees';
    }
    return '$sign\u20B9$rupees.${remPaise.toString().padLeft(2, '0')}';
  }
}
