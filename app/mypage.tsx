import { useFocusEffect } from "@react-navigation/native";
import { router } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Modal,
  RefreshControl,
  Text as RNText,
  TextInput as RNTextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import ScrollNavigator from "../components/ScrollNavigator";
import { Auth, Post, Posts, StatusType } from "../lib/api";
import { formatPostDateTime } from "../utils/dateFormat";
import { getSession } from "../utils/session";

const Text = (props: React.ComponentProps<typeof RNText>) => (
  <RNText {...props} allowFontScaling={false} />
);

const TextInput = (props: React.ComponentProps<typeof RNTextInput>) => (
  <RNTextInput {...props} allowFontScaling={false} />
);

const STATUS_TABS: (StatusType | "all")[] = ["all", "published", "closed"];

export default function MyPage() {
  const insets = useSafeAreaInsets();

  const colors = {
    background: "#fff",
    card: "#fff",
    text: "#000",
    border: "#000",
    primary: "#4A6CF7",
    link: "blue",
  };

  const [me, setMe] = useState<string | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [ownerScope, setOwnerScope] = useState<"mine" | "all">("all");
  const [tab, setTab] = useState<(StatusType | "all")>("all");
  const [items, setItems] = useState<Post[]>([]);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [repostingId, setRepostingId] = useState<number | null>(null);
  const [recreateTarget, setRecreateTarget] = useState<Post | null>(null);
  const [recreateAuthor, setRecreateAuthor] = useState("");
  const canManageAll = isOwner || isAdmin;
  const loadingRef = useRef(false);
  const requestIdRef = useRef(0);

  const scrollRef = useRef<any>(null);
  const scrollY = useRef(new Animated.Value(0)).current;
  const [contentHeight, setContentHeight] = useState(1);
  const [layoutHeight, setLayoutHeight] = useState(1);
  const getMetrics = useCallback(
    () => ({ contentHeight, layoutHeight }),
    [contentHeight, layoutHeight]
  );


  useEffect(() => {
    (async () => {
      const s = await getSession();
      if (!s.isLogin || !s.username) {
        Alert.alert("알림", "로그인이 필요합니다.");
        router.replace("/login");
        return;
      }
      try {
        const summary = await Auth.getMyPageSummary(s.username);
        const ok = summary.status === 0;
        setIsOwner(ok && !!summary.is_owner);
        setIsAdmin(ok && !!summary.admin_acknowledged);
      } catch {
        setIsOwner(false);
        setIsAdmin(false);
      }
      setMe(s.username);
    })();
  }, []);

  useFocusEffect(
    useCallback(() => {
      setTab("all");
      setOwnerScope("all");
    }, [])
  );

const fetchList = useCallback(
  async (reset = false) => {
    if (!me) return;
    if (!reset && loadingRef.current) return;

    const reqId = ++requestIdRef.current;
    loadingRef.current = true;
    setLoading(true);

    try {
      const res = await Posts.mylist(
        1, 
        me,
        {
          status: tab === "all" ? undefined : tab,
          cursor: reset ? undefined : cursor,
          limit: 20,
          scope: canManageAll ? ownerScope : "mine",
        }
      );
      if (reqId !== requestIdRef.current) return;

      const list = Array.isArray(res?.items) ? res.items : [];
      setItems(reset ? list : [...items, ...list]);
      setCursor(res?.next_cursor);
    } finally {
      if (reqId === requestIdRef.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  },
  [tab, cursor, items, me, canManageAll, ownerScope]
);

  useEffect(() => {
    if (!me) return;
    setCursor(undefined);
    setItems([]);
    fetchList(true);
  }, [tab, me, ownerScope, canManageAll]); 

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchList(true);
    setRefreshing(false);
  }, [fetchList]);

  const loadMore = useCallback(async () => {
    if (!cursor || loading || !me) return;
    await fetchList(false);
  }, [cursor, loading, me, fetchList]);

  const onDelete = (post: Post) => {
    Alert.alert("삭제", "정말 삭제하시겠습니까?", [
      { text: "취소" },
      {
        text: "삭제",
        style: "destructive",
        onPress: async () => {
          const prev = items;
          setItems(prev.filter((i) => i.id !== post.id));
          try {
            await Posts.remove(post.id);
          } catch {
            Alert.alert("오류", "삭제에 실패했습니다.");
            setItems(prev);
          }
        },
      },
    ]);
  };

  const onClose = async (post: Post) => {
    const prev = items;
    const next = prev.map((p) => (p.id === post.id ? { ...p, status: "closed" } : p));
    setItems(next);
    try {
      await Posts.changeStatus(post.id, "closed");
    } catch {
      Alert.alert("오류", "마감 처리에 실패했습니다.");
      setItems(prev);
    }
  };

  const onPublish = async (post: Post) => {
    const prev = items;
    const next = prev.map((p) => (p.id === post.id ? { ...p, status: "published" } : p));
    setItems(next);
    try {
      await Posts.changeStatus(post.id, "published");
    } catch {
      Alert.alert("오류", "게시 처리에 실패했습니다.");
      setItems(prev);
    }
  };

  const onEdit = (post: Post) => {
    router.push({ pathname: "/write", params: { id: String(post.id) } });
  };

  const runRecreate = async (postId: number, author: string) => {
    setRepostingId(postId);
    setRecreateTarget(null);
    try {
      await Posts.recreate(postId, author);
      Alert.alert(
        "완료",
        isOwner ? `작성자 '${author}'(으)로 재등록되었습니다.` : "재등록되었습니다.",
      );
      setCursor(undefined);
      await fetchList(true);
    } catch (e: any) {
      const msg =
        e?.response?.data?.detail ??
        e?.response?.data?.message ??
        e?.message ??
        "재등록에 실패했습니다.";
      Alert.alert("오류", String(msg));
    } finally {
      setRepostingId(null);
    }
  };

  const openRecreate = (post: Post) => {
    if (isOwner) {
      setRecreateTarget(post);
      setRecreateAuthor(me || "");
      return;
    }
    const author = post.author?.username?.trim() || me || "";
    if (!author) return;
    Alert.alert("재등록", "동일한 글을 복사해서 새 글로 등록할까요?", [
      { text: "취소", style: "cancel" },
      { text: "재등록", onPress: () => void runRecreate(post.id, author) },
    ]);
  };

  const submitRecreate = async () => {
    if (!recreateTarget) return;
    const author = recreateAuthor.trim();
    if (!author) {
      Alert.alert("알림", "새 작성자 닉네임을 입력해 주세요.");
      return;
    }
    await runRecreate(recreateTarget.id, author);
  };

  const renderItem = ({ item }: { item: Post }) => (
      <View
        style={{
          backgroundColor: colors.card,
          borderRadius: 16,
          padding: 16,
          marginVertical: 8,
          gap: 8,
          borderWidth: 1,
          borderColor: colors.border,
          position: "relative",
        }}
      >
        <TouchableOpacity
          onPress={() => openRecreate(item)}
          disabled={repostingId === item.id}
          style={{
            position: "absolute",
            top: 10,
            right: 10,
            zIndex: 2,
            borderWidth: 1,
            borderColor: colors.primary,
            backgroundColor: "#EEF4FF",
            borderRadius: 8,
            paddingHorizontal: 10,
            paddingVertical: 5,
            opacity: repostingId === item.id ? 0.5 : 1,
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: "800", color: colors.primary }}>
            {repostingId === item.id ? "재등록 중..." : "재등록"}
          </Text>
        </TouchableOpacity>
        <Text
          style={{
            fontSize: 16,
            fontWeight: "bold",
            color: colors.text,
            paddingRight: 72,
          }}
        >
          {item.title}
        </Text>
        <Text style={{ fontSize: 13, fontWeight: "600", color: "#4A6CF7" }}>
          {item.author?.username ?? "-"}
        </Text>
        <Text numberOfLines={2} style={{ color: colors.text }}>
          {item.content}
        </Text>
        <Text style={{ fontSize: 12, color: colors.text }}>
          지역: {item.province} {item.city} · {formatPostDateTime(item.created_at)}
        </Text>

        <View
          style={{
            flexDirection: "row",
            gap: 4,
            marginTop: 8,
            flexWrap: "nowrap",
            justifyContent: "space-between",
          }}
        >
          <ActionBtn label="수정" onPress={() => onEdit(item)} colors={colors} />
          <ActionBtn
            label="마감"
            onPress={() => onClose(item)}
            disabled={item.status === "closed"}
            colors={colors}
          />
          <ActionBtn
            label="게시"
            onPress={() => onPublish(item)}
            disabled={item.status === "published"}
            colors={colors}
          />
          <ActionBtn label="삭제" danger onPress={() => onDelete(item)} colors={colors} />
        </View>
      </View>
  );

  return (
    <View
      style={{
        flex: 1,
        padding: 16,
        paddingBottom: 16 + (insets.bottom ?? 0),
        backgroundColor: colors.background,
      }}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        {STATUS_TABS.map((s) => (
          <Tab
            key={s}
            active={tab === s}
            label={s === "all" ? "전체" : s === "published" ? "게시내역" : "마감내역"}
            onPress={() => setTab(s)}
            colors={colors}
          />
        ))}
        {canManageAll && (
          <Tab
            active={ownerScope === "mine"}
            label="내글보기"
            onPress={() => setOwnerScope((prev) => (prev === "mine" ? "all" : "mine"))}
            colors={colors}
          />
        )}
      </View>

      <Animated.FlatList
        ref={scrollRef}
        data={items}
        keyExtractor={(p) => String(p.id)}
        renderItem={renderItem}
        contentContainerStyle={{ paddingBottom: 24 }}
        onEndReachedThreshold={0.2}
        onEndReached={loadMore}
        showsVerticalScrollIndicator={false}
        onContentSizeChange={(_, h) => setContentHeight(h)}
        onLayout={(e) => setLayoutHeight(e.nativeEvent.layout.height)}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: false,
        })}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#000"
            titleColor="#000"
          />
        }
        ListFooterComponent={loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
        ListEmptyComponent={
          !loading ? (
            <Text style={{ textAlign: "center", color: colors.text, marginTop: 40 }}>
              내 글이 없습니다.
            </Text>
          ) : null
        }
      />

      <ScrollNavigator
        scrollY={scrollY}
        getMetrics={getMetrics}
        rightOffset={0}
        onTop={() => scrollRef.current?.scrollToOffset?.({ offset: 0, animated: true })}
        onBottom={() =>
          scrollRef.current?.scrollToOffset?.({
            offset: Math.max(contentHeight - layoutHeight, 0),
            animated: true,
          })
        }
        bottomOffset={0}
        topOffset={0}
        trackOpacity={0.6}
        thumbOpacity={1.0}
        barWidth={4}
      />

      <Modal
        visible={!!recreateTarget}
        transparent
        animationType="fade"
        onRequestClose={() => setRecreateTarget(null)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.45)",
            justifyContent: "center",
            padding: 24,
          }}
        >
          <View
            style={{
              backgroundColor: "#fff",
              borderRadius: 14,
              borderWidth: 1,
              borderColor: "#000",
              padding: 16,
              gap: 10,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "900", color: "#0B1B3A" }}>재등록</Text>
            <Text style={{ fontSize: 13, color: "#666", lineHeight: 18 }}>
              동일 내용으로 새 글을 등록합니다. 새 작성자 닉네임만 지정해 주세요.
            </Text>
            <TextInput
              value={recreateAuthor}
              onChangeText={setRecreateAuthor}
              placeholder="새 작성자 닉네임"
              placeholderTextColor="#999"
              autoCapitalize="none"
              style={{
                borderWidth: 1,
                borderColor: "#000",
                borderRadius: 8,
                paddingHorizontal: 12,
                paddingVertical: 10,
                color: "#111",
                fontSize: 14,
              }}
            />
            <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
              <TouchableOpacity
                onPress={() => setRecreateTarget(null)}
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor: "#ccc",
                  borderRadius: 8,
                  paddingVertical: 11,
                  alignItems: "center",
                }}
              >
                <Text style={{ fontWeight: "700", color: "#333" }}>닫기</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void submitRecreate()}
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor: colors.primary,
                  backgroundColor: colors.primary,
                  borderRadius: 8,
                  paddingVertical: 11,
                  alignItems: "center",
                }}
              >
                <Text style={{ fontWeight: "700", color: "#fff" }}>재등록</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Tab({
  label,
  active,
  onPress,
  colors,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  colors: any;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={{
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 999,
        backgroundColor: active ? colors.primary : colors.card,
        borderWidth: 1,
        borderColor: active ? colors.primary : colors.border,
      }}
    >
      <Text style={{ color: active ? "#fff" : colors.text, fontWeight: "600" }}>{label}</Text>
    </TouchableOpacity>
  );
}

function ActionBtn({
  label,
  onPress,
  danger,
  disabled,
  colors,
}: {
  label: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
  colors: any;
}) {
  const bg = danger ? colors.card : colors.card;
  const border = danger ? "#ff6b63" : colors.border;
  const textColor = danger ? "#ff6b63" : colors.text;

  return (
    <TouchableOpacity
      onPress={disabled ? undefined : onPress}
      activeOpacity={disabled ? 1 : 0.2}
      style={{
        flex: 1,
        minWidth: 0,
        paddingVertical: 6,
        paddingHorizontal: 8,
        borderRadius: 8,
        backgroundColor: bg,
        borderWidth: 1,
        borderColor: border,
        opacity: disabled ? 0.35 : 1,
        alignItems: "center",
      }}
    >
      <Text numberOfLines={1} ellipsizeMode="tail" style={{ color: textColor, fontWeight: "600", fontSize: 12 }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}
