import 'package:demo/core/theme/app_theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

// Replace "demo" in imports with the package name from pubspec.yaml.
// Add every screen here. Each is checked in both themes and with 200 % text.
Widget _screen() => Scaffold(
  appBar: AppBar(title: const Text('Title')),
  body: Column(
    children: [
      const Text('Body text'),
      FilledButton(onPressed: () {}, child: const Text('Continue')),
      IconButton(
        onPressed: () {},
        tooltip: 'Close',
        icon: const Icon(Icons.close),
      ),
    ],
  ),
);

void main() {
  for (final (name, theme) in [
    ('light', lightTheme()),
    ('dark', darkTheme()),
  ]) {
    for (final scale in [1.0, 2.0]) {
      testWidgets('accessibility guidelines: $name at ${scale}x text', (
        tester,
      ) async {
        final semantics = tester.ensureSemantics();
        tester.platformDispatcher.textScaleFactorTestValue = scale;
        addTearDown(tester.platformDispatcher.clearAllTestValues);
        await tester.pumpWidget(MaterialApp(theme: theme, home: _screen()));
        await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
        await expectLater(tester, meetsGuideline(iOSTapTargetGuideline));
        await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
        await expectLater(tester, meetsGuideline(textContrastGuideline));
        expect(
          tester.takeException(),
          isNull,
          reason: 'a layout overflow at ${scale}x is a failure',
        );
        semantics.dispose();
      });
    }
  }
}
