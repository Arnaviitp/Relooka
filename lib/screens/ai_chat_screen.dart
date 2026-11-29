import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'package:relooka/core/app_colors.dart';
import 'package:relooka/core/app_routes.dart';
import 'package:relooka/core/app_theme.dart';
import 'package:relooka/models/product_model.dart';
import 'package:relooka/services/api_client.dart';
import 'package:relooka/widgets/app_navbar.dart';

class _ChatMessage {
  final String role; // 'user' | 'assistant'
  final String text;
  final List<Product> recommendations;
  final List<String> suggestions;

  const _ChatMessage({
    required this.role,
    required this.text,
    this.recommendations = const [],
    this.suggestions = const [],
  });
}

class AiChatScreen extends StatefulWidget {
  const AiChatScreen({super.key});

  @override
  State<AiChatScreen> createState() => _AiChatScreenState();
}

class _AiChatScreenState extends State<AiChatScreen> {
  final TextEditingController _controller = TextEditingController();
  final ScrollController _scrollController = ScrollController();

  final List<_ChatMessage> _messages = [];
  bool _sending = false;

  final List<String> _suggestions = [
    'Help me find an outfit for a wedding',
    'Suggest a look for a casual outing',
    'How does clothing rental work?',
    'Help me style my wardrobe',
  ];

  @override
  void dispose() {
    _controller.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients) {
        _scrollController.animateTo(
          _scrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 300),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> _sendMessage([String? message]) async {
    final text = (message ?? _controller.text).trim();
    if (text.isEmpty || _sending) return;

    final api = context.read<ApiClient>();

    setState(() {
      _messages.add(_ChatMessage(role: 'user', text: text));
      _controller.clear();
      _sending = true;
    });
    _scrollToBottom();

    try {
      final res = await api.post('/ai/chat', {
        'message': text,
        'history': [
          for (final m in _messages.take(10)) {'role': m.role, 'text': m.text},
        ],
      });

      final data = res['data'] as Map<String, dynamic>? ?? {};
      final reply = (data['reply'] ?? 'Here are some outfit ideas for you!').toString();
      final rawRecs = data['recommendedListings'] as List? ?? const [];
      final recs = rawRecs
          .whereType<Map<String, dynamic>>()
          .map((j) => Product.fromListingJson(j, resolveMediaUrl: api.resolveMediaUrl))
          .toList();
      final followUps = (data['suggestions'] as List?)
              ?.map((e) => e.toString())
              .toList() ??
          const <String>[];

      if (!mounted) return;
      setState(() {
        _messages.add(_ChatMessage(
          role: 'assistant',
          text: reply,
          recommendations: recs,
          suggestions: followUps,
        ));
        _sending = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _messages.add(const _ChatMessage(
          role: 'assistant',
          text:
              'I am having trouble connecting to the styling server right now. '
              'In the meantime, browse our Rent tab for Sarees, Lehengas, Anarkalis, and Sherwanis!',
        ));
        _sending = false;
      });
    }
    _scrollToBottom();
  }

  void _newChat() {
    setState(() {
      _messages.clear();
      _controller.clear();
      _sending = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.of(context).size.width >= 800;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: const AppNavbar(current: AppRoutes.aiChat),
      body: SafeArea(
        top: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 1200),
            child: Padding(
              padding: EdgeInsets.fromLTRB(
                wide ? 32 : 14,
                20,
                wide ? 32 : 14,
                20,
              ),
              child: Column(
                children: [
                  _buildHeader(wide),
                  const SizedBox(height: 20),
                  Expanded(
                    child: _buildChatPanel(wide),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildHeader(bool wide) {
    return Row(
      children: [
        Container(
          width: 50,
          height: 50,
          decoration: BoxDecoration(
            color: AppColors.brown,
            borderRadius: BorderRadius.circular(15),
          ),
          child: const Icon(
            Icons.auto_awesome,
            color: AppColors.accent,
            size: 27,
          ),
        ),
        const SizedBox(width: 13),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'ReLooka AI',
                style: AppTheme.heading(
                  size: wide ? 25 : 21,
                  color: AppColors.brown,
                ),
              ),
              const Text(
                'Your personal fashion assistant',
                style: TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
            ],
          ),
        ),
        if (wide)
          OutlinedButton.icon(
            onPressed: _newChat,
            icon: const Icon(Icons.add, size: 18),
            label: const Text('New chat'),
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.brown,
              side: const BorderSide(color: AppColors.border),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
          )
        else
          IconButton(
            tooltip: 'New chat',
            onPressed: _newChat,
            icon: const Icon(Icons.add_comment_outlined),
            color: AppColors.brown,
          ),
      ],
    );
  }

  Widget _buildChatPanel(bool wide) {
    return Container(
      decoration: BoxDecoration(
        color: AppColors.card,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: AppColors.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        children: [
          _buildStatusBar(),
          Expanded(
            child: ListView(
              controller: _scrollController,
              padding: EdgeInsets.all(wide ? 28 : 16),
              children: [
                if (_messages.isEmpty)
                  _buildWelcome(wide)
                else ...[
                  for (final msg in _messages)
                    msg.role == 'user'
                        ? _buildUserMessage(msg.text)
                        : _buildAssistantMessage(msg),
                  if (_sending) _buildTypingIndicator(),
                ],
              ],
            ),
          ),
          _buildComposer(wide),
        ],
      ),
    );
  }

  Widget _buildStatusBar() {
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: 16,
        vertical: 11,
      ),
      decoration: const BoxDecoration(
        border: Border(
          bottom: BorderSide(color: AppColors.border),
        ),
      ),
      child: Row(
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: const BoxDecoration(
              color: AppColors.success,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 9),
          const Expanded(
            child: Text(
              'Fashion assistant · Live Catalog Connected',
              style: TextStyle(
                fontWeight: FontWeight.w600,
                fontSize: 13,
                color: AppColors.brown,
              ),
            ),
          ),
          Container(
            padding: const EdgeInsets.symmetric(
              horizontal: 10,
              vertical: 5,
            ),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(20),
            ),
            child: const Text(
              'Stylist Online',
              style: TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.w600,
                color: AppColors.success,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildWelcome(bool wide) {
    return Padding(
      padding: EdgeInsets.symmetric(
        vertical: wide ? 45 : 24,
      ),
      child: Column(
        children: [
          Container(
            width: 76,
            height: 76,
            decoration: BoxDecoration(
              color: AppColors.surface,
              shape: BoxShape.circle,
              border: Border.all(color: AppColors.border),
            ),
            child: const Icon(
              Icons.auto_awesome,
              color: AppColors.lendPrimary,
              size: 38,
            ),
          ),
          const SizedBox(height: 22),
          Text(
            'Style starts here.',
            textAlign: TextAlign.center,
            style: AppTheme.heading(
              size: wide ? 34 : 27,
              color: AppColors.brown,
            ),
          ),
          const SizedBox(height: 10),
          const Text(
            "Hello! I'm ReLooka AI, your personal fashion assistant.\n"
            'Discover outfits, explore styles and make your wardrobe work for you.',
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 14,
              height: 1.6,
              color: AppColors.textSecondary,
            ),
          ),
          const SizedBox(height: 34),
          const Align(
            alignment: Alignment.centerLeft,
            child: Text(
              'WHAT CAN I HELP YOU WITH?',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                letterSpacing: 1.2,
                color: AppColors.textSecondary,
              ),
            ),
          ),
          const SizedBox(height: 14),
          LayoutBuilder(
            builder: (context, constraints) {
              final columns = constraints.maxWidth >= 600 ? 2 : 1;
              final width =
                  (constraints.maxWidth - (columns - 1) * 12) / columns;

              return Wrap(
                spacing: 12,
                runSpacing: 12,
                children: [
                  for (final suggestion in _suggestions)
                    SizedBox(
                      width: width,
                      child: _SuggestionCard(
                        text: suggestion,
                        onTap: () => _sendMessage(suggestion),
                      ),
                    ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _buildUserMessage(String message) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 20),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.end,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Flexible(
            child: Container(
              padding: const EdgeInsets.symmetric(
                horizontal: 17,
                vertical: 13,
              ),
              decoration: const BoxDecoration(
                color: AppColors.brown,
                borderRadius: BorderRadius.only(
                  topLeft: Radius.circular(18),
                  topRight: Radius.circular(5),
                  bottomLeft: Radius.circular(18),
                  bottomRight: Radius.circular(18),
                ),
              ),
              child: Text(
                message,
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 14,
                  height: 1.5,
                ),
              ),
            ),
          ),
          const SizedBox(width: 10),
          const CircleAvatar(
            radius: 17,
            backgroundColor: AppColors.lendSurface,
            child: Icon(
              Icons.person_outline,
              size: 19,
              color: AppColors.lendPrimary,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildAssistantMessage(_ChatMessage msg) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 20),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const CircleAvatar(
            radius: 17,
            backgroundColor: AppColors.brown,
            child: Icon(
              Icons.auto_awesome,
              size: 18,
              color: AppColors.accent,
            ),
          ),
          const SizedBox(width: 10),
          Flexible(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 17,
                    vertical: 14,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.background,
                    border: Border.all(color: AppColors.border),
                    borderRadius: const BorderRadius.only(
                      topLeft: Radius.circular(5),
                      topRight: Radius.circular(18),
                      bottomLeft: Radius.circular(18),
                      bottomRight: Radius.circular(18),
                    ),
                  ),
                  child: Text(
                    msg.text.replaceAll('**', ''),
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 14,
                      height: 1.55,
                    ),
                  ),
                ),
                if (msg.recommendations.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 10,
                    runSpacing: 10,
                    children: [
                      for (final p in msg.recommendations)
                        InkWell(
                          borderRadius: BorderRadius.circular(12),
                          onTap: () => Navigator.of(context).pushNamed(
                            AppRoutes.product,
                            arguments: p,
                          ),
                          child: Container(
                            width: 210,
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: AppColors.surface,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: AppColors.border),
                            ),
                            child: Row(
                              children: [
                                Container(
                                  width: 44,
                                  height: 52,
                                  decoration: BoxDecoration(
                                    color: p.color,
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  clipBehavior: Clip.antiAlias,
                                  child: p.imageUrl != null &&
                                          p.imageUrl!.startsWith('http')
                                      ? Image.network(p.imageUrl!,
                                          fit: BoxFit.cover)
                                      : const Icon(Icons.checkroom,
                                          color: Colors.white70),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        p.name,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                            fontWeight: FontWeight.w700,
                                            fontSize: 12),
                                      ),
                                      Text(
                                        '${p.category} · ${rupees(p.rentPerDay)}/day',
                                        style: const TextStyle(
                                            fontSize: 11,
                                            color: AppColors.textSecondary),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
                if (msg.suggestions.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      for (final s in msg.suggestions)
                        ActionChip(
                          label: Text(s, style: const TextStyle(fontSize: 11)),
                          backgroundColor: AppColors.background,
                          onPressed: () => _sendMessage(s),
                        ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildTypingIndicator() {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Row(
        children: [
          const CircleAvatar(
            radius: 17,
            backgroundColor: AppColors.brown,
            child: Icon(Icons.auto_awesome, size: 18, color: AppColors.accent),
          ),
          const SizedBox(width: 10),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            decoration: BoxDecoration(
              color: AppColors.background,
              border: Border.all(color: AppColors.border),
              borderRadius: BorderRadius.circular(14),
            ),
            child: const Text(
              'Styling recommendations...',
              style: TextStyle(
                color: AppColors.textSecondary,
                fontSize: 13,
                fontStyle: FontStyle.italic,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildComposer(bool wide) {
    return Container(
      padding: EdgeInsets.fromLTRB(
        wide ? 22 : 12,
        14,
        wide ? 22 : 12,
        14,
      ),
      decoration: const BoxDecoration(
        color: AppColors.background,
        border: Border(
          top: BorderSide(color: AppColors.border),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: TextField(
              controller: _controller,
              minLines: 1,
              maxLines: 4,
              textCapitalization: TextCapitalization.sentences,
              textInputAction: TextInputAction.send,
              onSubmitted: (_) => _sendMessage(),
              decoration: InputDecoration(
                hintText: 'Ask ReLooka AI anything...',
                hintStyle: const TextStyle(
                  fontSize: 13,
                  color: AppColors.textSecondary,
                ),
                filled: true,
                fillColor: AppColors.surface,
                contentPadding: const EdgeInsets.symmetric(
                  horizontal: 17,
                  vertical: 14,
                ),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide.none,
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide.none,
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: const BorderSide(
                    color: AppColors.lendPrimary,
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(width: 10),
          SizedBox(
            height: 50,
            width: 50,
            child: IconButton.filled(
              onPressed: _sending ? null : () => _sendMessage(),
              style: IconButton.styleFrom(
                backgroundColor: AppColors.brown,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(15),
                ),
              ),
              icon: _sending
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Colors.white,
                      ),
                    )
                  : const Icon(Icons.arrow_upward),
              tooltip: 'Send message',
            ),
          ),
        ],
      ),
    );
  }
}

class _SuggestionCard extends StatelessWidget {
  final String text;
  final VoidCallback onTap;

  const _SuggestionCard({
    required this.text,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.background,
      borderRadius: BorderRadius.circular(13),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(13),
        child: Container(
          padding: const EdgeInsets.symmetric(
            horizontal: 14,
            vertical: 15,
          ),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(13),
            border: Border.all(color: AppColors.border),
          ),
          child: Row(
            children: [
              const Icon(
                Icons.arrow_outward,
                size: 17,
                color: AppColors.lendPrimary,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  text,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: AppColors.textPrimary,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
