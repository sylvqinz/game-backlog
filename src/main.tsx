import {
  StrictMode,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createRoot } from "react-dom/client";
import {
  CalendarDays,
  CheckCircle2,
  CircleDashed,
  Clock3,
  Download,
  ExternalLink,
  Gamepad2,
  PackageCheck,
  Plus,
  Save,
  Search,
  ShoppingCart,
  Trash2,
  Trophy,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { CollectionStatus, Game, GameStatus } from "./types";
import { fromGameRow, isSupabaseConfigured, supabase, type GameRow } from "./supabase";
import "./styles.css";

const LOCAL_GAMES_KEY = "game-backlog.local-games";
const DELETED_GAMES_KEY = "game-backlog.deleted-games";
const fallbackCover =
  "https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1200&q=80";

const statusLabels: Record<GameStatus, string> = {
  todo: "À faire",
  playing: "En cours",
  done: "Terminé",
};

const statusIcons = {
  todo: CircleDashed,
  playing: Clock3,
  done: CheckCircle2,
};

const allStatuses: Array<GameStatus | "all"> = [
  "all",
  "todo",
  "playing",
  "done",
];

const supportOptions = ["PC", "Switch", "PS1", "PS2", "PS3", "PSP", "GameCube", "GBA"];
const deviceOptions = ["PC", "Switch", "Retroid Pocket Flip 2", "Retroid Pocket 6"];
const deviceAliases: Record<string, string> = {
  "FLIP 2": "Retroid Pocket Flip 2",
  RP6: "Retroid Pocket 6",
};

const collectionLabels: Record<CollectionStatus, string> = {
  none: "Non concerné",
  wanted: "À acheter",
  owned: "Possédé",
};

type RawgPreview = {
  title: string;
  rawgUrl: string;
  images: string[];
};

function App() {
  const [route, setRoute] = useState(() => getCurrentRoute());
  const [baseGames, setBaseGames] = useState<Game[]>([]);
  const [localGames, setLocalGames] = useState<Game[]>(() => readLocalGames());
  const [deletedGameIds, setDeletedGameIds] = useState<string[]>(() => readDeletedGameIds());
  const [activeStatus, setActiveStatus] = useState<GameStatus | "all">(
    readStatusFilter,
  );
  const [query, setQuery] = useState(() => readUrlFilter("q", ""));
  const [platform, setPlatform] = useState(() => readUrlFilter("support", "all"));
  const [collectionFilter, setCollectionFilter] = useState<
    CollectionStatus | "all"
  >(readCollectionFilter);
  const [selectedGame, setSelectedGame] = useState<Game | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [isMutating, setIsMutating] = useState(false);

  useEffect(() => {
    function syncRoute() {
      setRoute(getCurrentRoute());
    }

    window.addEventListener("hashchange", syncRoute);
    return () => window.removeEventListener("hashchange", syncRoute);
  }, []);

  useEffect(() => {
    if (isSupabaseConfigured) {
      loadSupabaseGames();
      return;
    }

    fetch("./games.json")
      .then((response) => {
        if (!response.ok) {
          throw new Error("Impossible de charger les jeux");
        }
        return response.json() as Promise<Game[]>;
      })
      .then(setBaseGames)
      .catch(() => setLoadError(true));
  }, []);

  useEffect(() => {
    if (!supabase) {
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setUserEmail(data.session?.user.email ?? null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user.email ?? null);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    localStorage.setItem(LOCAL_GAMES_KEY, JSON.stringify(localGames));
  }, [localGames]);

  useEffect(() => {
    localStorage.setItem(DELETED_GAMES_KEY, JSON.stringify(deletedGameIds));
  }, [deletedGameIds]);

  useEffect(() => {
    const url = new URL(window.location.href);
    updateUrlFilter(url, "status", activeStatus, "all");
    updateUrlFilter(url, "support", platform, "all");
    updateUrlFilter(url, "collection", collectionFilter, "all");
    updateUrlFilter(url, "q", query.trim(), "");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [activeStatus, collectionFilter, platform, query]);

  const games = useMemo(() => {
    if (isSupabaseConfigured) {
      return baseGames;
    }

    return [...baseGames, ...localGames].filter(
      (game) => !deletedGameIds.includes(game.id),
    );
  }, [baseGames, deletedGameIds, localGames]);

  const heroCover = useMemo(() => {
    const mgs3 = games.find((game) =>
      game.title.toLowerCase().includes("metal gear solid 3"),
    );

    return mgs3?.cover || fallbackCover;
  }, [games]);

  const deviceFilters = useMemo(
    () => [
      "all",
      ...Array.from(
        new Set(
          games.flatMap((game) => [
            getGameSupport(game),
            ...getGameDevices(game),
          ]),
        ),
      )
        .filter(Boolean)
        .sort(),
    ],
    [games],
  );

  const filteredGames = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    return games.filter((game) => {
      const matchesStatus = matchesGameStatusFilter(game, activeStatus);
      const matchesCollectionFilter =
        collectionFilter === "all" || game.collectionStatus === collectionFilter;
      const matchesPlatform =
        platform === "all" ||
        getGameSupport(game) === platform ||
        getGameDevices(game).includes(platform);
      const searchable = [
        game.title,
        getGameSupport(game),
        ...getGameDevices(game),
        game.developer,
        game.publisher,
        game.personalNote,
        hasBeenCompleted(game) ? "terminé déjà terminé fini completed" : "",
        game.collectionStatus === "wanted" ? "à collectionner rechercher" : "",
        game.collectionStatus === "owned" ? "en collection possédé" : "",
        ...game.genres,
      ]
        .join(" ")
        .toLowerCase();

      return (
        matchesStatus &&
        matchesCollectionFilter &&
        matchesPlatform &&
        searchable.includes(normalizedQuery)
      );
    });
  }, [activeStatus, collectionFilter, games, platform, query]);

  const stats = useMemo(
    () => ({
      total: games.length,
      done: games.filter((game) => game.status === "done" || hasBeenCompleted(game))
        .length,
      playing: games.filter((game) => game.status === "playing").length,
      todo: games.filter((game) => game.status === "todo").length,
    }),
    [games],
  );
  const isAdminRoute = route === "admin";
  const canManageGames = isAdminRoute && (!isSupabaseConfigured || Boolean(userEmail));
  const collectionFilterLabel =
    collectionFilter === "all" ? "Toutes" : collectionLabels[collectionFilter];
  const platformFilterLabel = platform === "all" ? "Tous" : platform;

  async function loadSupabaseGames() {
    if (!supabase) {
      return;
    }

    const { data, error } = await supabase
      .from("games")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      setLoadError(true);
      setStatusMessage(error.message);
      return;
    }

    setBaseGames((data as GameRow[]).map(fromGameRow));
    setLoadError(false);
  }

  async function addTodoGame(
    title: string,
    support: string,
    gameDevices: string[],
    status: GameStatus,
    completedOnce: boolean,
    collectionStatus: CollectionStatus,
  ) {
    const nextCompletedOnce = status === "done" || completedOnce;
    const nextActiveStatus = nextCompletedOnce ? "done" : status;

    if (supabase) {
      setIsMutating(true);
      setStatusMessage("Recherche RAWG en cours...");

      const { data, error } = await supabase.functions.invoke("add-game", {
        body: {
          title,
          support,
          platforms: gameDevices,
          status,
          completedOnce: nextCompletedOnce,
          collectionStatus,
        },
      });

      setIsMutating(false);

      if (error) {
        setStatusMessage(error.message);
        return false;
      }

      const addedGame = {
        ...fromGameRow(data.game as GameRow),
        status,
        completedOnce: nextCompletedOnce,
      };

      const { error: syncError } = await supabase
        .from("games")
        .update({
          status,
          completed_once: nextCompletedOnce,
        })
        .eq("id", addedGame.id);

      if (syncError) {
        setStatusMessage(syncError.message);
        return false;
      }

      setBaseGames((currentGames) => [addedGame, ...currentGames]);
      setActiveStatus(nextActiveStatus);
      setPlatform(gameDevices[0] || "all");
      setStatusMessage("Jeu ajouté et enrichi.");
      return true;
    }

    const game: Game = {
      id: `local-${slugify(title)}-${Date.now()}`,
      title,
      status,
      completedOnce: nextCompletedOnce,
      collectionStatus,
      support,
      platform: gameDevices[0] || support || "Non défini",
      platforms: gameDevices,
      priority: "medium",
      personalRating: null,
      personalNote: "Ajouté depuis l'app. À enrichir avec RAWG lors du prochain export.",
      cover: fallbackCover,
      description: "Jeu ajouté manuellement, en attente d'enrichissement.",
      released: "",
      genres: [],
      developer: "Inconnu",
      publisher: "Inconnu",
    };

    setLocalGames((currentGames) => [game, ...currentGames]);
    setActiveStatus(nextActiveStatus);
    setPlatform(gameDevices[0] || "all");
    return true;
  }

  async function findRawgCovers(title: string) {
    if (!supabase) {
      return null;
    }

    setIsMutating(true);
    setStatusMessage("Recherche des images RAWG...");
    const { data, error } = await supabase.functions.invoke("add-game", {
      body: { title, previewOnly: true },
    });
    setIsMutating(false);

    if (error) {
      setStatusMessage(error.message);
      return null;
    }

    const preview = (data.preview || null) as RawgPreview | null;
    setStatusMessage(
      preview
        ? `${preview.images.length} image(s) RAWG trouvée(s) pour ${preview.title}.`
        : "Aucun résultat RAWG trouvé. Le jeu peut quand même être ajouté.",
    );
    return preview;
  }

  async function updateGame(updatedGame: Game) {
    if (supabase) {
      setIsMutating(true);
      const { error } = await supabase
        .from("games")
        .update(toGameUpdateRow(updatedGame))
        .eq("id", updatedGame.id);
      setIsMutating(false);

      if (error) {
        setStatusMessage(error.message);
        return false;
      }

      setBaseGames((currentGames) =>
        currentGames.map((game) => (game.id === updatedGame.id ? updatedGame : game)),
      );
      setSelectedGame((currentGame) =>
        currentGame?.id === updatedGame.id ? updatedGame : currentGame,
      );
      setStatusMessage("Jeu mis à jour.");
      return true;
    }

    setLocalGames((currentGames) =>
      currentGames.map((game) => (game.id === updatedGame.id ? updatedGame : game)),
    );
    setBaseGames((currentGames) =>
      currentGames.map((game) => (game.id === updatedGame.id ? updatedGame : game)),
    );
    setSelectedGame((currentGame) =>
      currentGame?.id === updatedGame.id ? updatedGame : currentGame,
    );
    return true;
  }

  function exportGames() {
    const blob = new Blob([`${JSON.stringify(games, null, 2)}\n`], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "games.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function deleteGame(game: Game) {
    const shouldDelete = window.confirm(`Supprimer "${game.title}" du backlog ?`);

    if (!shouldDelete) {
      return;
    }

    if (supabase) {
      setIsMutating(true);
      const { error } = await supabase.from("games").delete().eq("id", game.id);
      setIsMutating(false);

      if (error) {
        setStatusMessage(error.message);
        return;
      }

      setBaseGames((currentGames) =>
        currentGames.filter((currentGame) => currentGame.id !== game.id),
      );
      setSelectedGame((currentGame) => (currentGame?.id === game.id ? null : currentGame));
      setStatusMessage("Jeu supprimé.");
      return;
    }

    setLocalGames((currentGames) =>
      currentGames.filter((currentGame) => currentGame.id !== game.id),
    );
    setDeletedGameIds((currentIds) =>
      currentIds.includes(game.id) ? currentIds : [...currentIds, game.id],
    );
    setSelectedGame((currentGame) => (currentGame?.id === game.id ? null : currentGame));
  }

  async function requestLogin(email: string, password: string) {
    if (!supabase) {
      return;
    }

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    setStatusMessage(error ? error.message : "Connecté.");
  }

  async function logout() {
    if (!supabase) {
      return;
    }

    await supabase.auth.signOut();
    setStatusMessage("Déconnecté.");
  }

  return (
    <main className="app-shell">
      <section className="hero">
        <div className="hero-cover" aria-hidden="true">
          <img src={heroCover} alt="" />
        </div>
        <div className="hero-copy">
          <h1>Game Backlog</h1>
        </div>

        <div className="stats" aria-label="Statistiques du backlog">
          <Stat icon={Gamepad2} label="Total" value={stats.total} />
          <Stat icon={CircleDashed} label="À faire" value={stats.todo} />
          <Stat icon={CheckCircle2} label="Terminé" value={stats.done} />
          <Stat icon={Clock3} label="En cours" value={stats.playing} />
        </div>
      </section>

      {isAdminRoute && isSupabaseConfigured ? (
        <section className="admin-session" aria-label="Session administrateur">
          <div>
            <span>Admin</span>
            <strong>{userEmail ? "Session active" : "Connexion requise"}</strong>
          </div>
          <AuthPanel
            userEmail={userEmail}
            onLogin={requestLogin}
            onLogout={logout}
          />
        </section>
      ) : null}

      {isAdminRoute ? (
        <section
          className={`add-panel ${!isSupabaseConfigured ? "with-export" : ""}`}
          aria-label="Administration du backlog"
        >
          <AddGameForm
            isDisabled={isSupabaseConfigured && !userEmail}
            isSubmitting={isMutating}
            onAdd={addTodoGame}
          />
          {!isSupabaseConfigured ? (
            <button className="export-button" type="button" onClick={exportGames}>
              <Download size={18} aria-hidden="true" />
              Exporter le JSON
            </button>
          ) : null}
        </section>
      ) : null}

      {isAdminRoute && statusMessage ? (
        <p className="status-message">{statusMessage}</p>
      ) : null}

      <section className="controls" aria-label="Filtres">
        <label className="search-field">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">Rechercher</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rechercher un jeu, genre, studio..."
          />
        </label>

        <div className="status-tabs" aria-label="Statut">
          {allStatuses.map((status) => (
            <button
              key={status}
              className={activeStatus === status ? "active" : ""}
              type="button"
              onClick={() => setActiveStatus(status)}
            >
              {status === "all" ? "Tous" : statusLabels[status]}
            </button>
          ))}
        </div>

        <label className="select-field collection-select">
          <span>Collection</span>
          <select
            value={collectionFilter}
            style={{ width: `${Math.max(8, collectionFilterLabel.length + 2)}ch` }}
            onChange={(event) =>
              setCollectionFilter(event.target.value as CollectionStatus | "all")
            }
          >
            <option value="all">Toutes</option>
            <option value="wanted">À acheter</option>
            <option value="owned">Possédé</option>
            <option value="none">Non concerné</option>
          </select>
        </label>

        <label className="select-field">
          <span>Support</span>
          <select
            value={platform}
            style={{ width: `${Math.max(6, platformFilterLabel.length + 2)}ch` }}
            onChange={(event) => setPlatform(event.target.value)}
          >
            {deviceFilters.map((platformName) => (
              <option key={platformName} value={platformName}>
                {platformName === "all" ? "Tous" : platformName}
              </option>
            ))}
          </select>
        </label>
      </section>

      {loadError ? (
        <p className="empty-state">Impossible de charger le fichier games.json.</p>
      ) : (
        <section className="game-grid" aria-label="Liste des jeux">
          {filteredGames.map((game) => (
            <GameCard
              key={game.id}
              game={game}
              canDelete={canManageGames}
              onDelete={() => deleteGame(game)}
              onSelect={() => setSelectedGame(game)}
            />
          ))}
        </section>
      )}

      {!loadError && filteredGames.length === 0 ? (
        <p className="empty-state">Aucun jeu ne correspond aux filtres.</p>
      ) : null}

      {selectedGame ? (
        <GameDialog
          game={selectedGame}
          canDelete={canManageGames}
          canEdit={canManageGames}
          onClose={() => setSelectedGame(null)}
          onDelete={() => deleteGame(selectedGame)}
          onFindCovers={findRawgCovers}
          onSave={updateGame}
        />
      ) : null}

      <footer>
        Données enrichies via RAWG lorsque disponibles.
        {!isSupabaseConfigured ? (
          <>
            {" "}
            Mets à jour le catalogue dans <code>public/games.json</code>.
          </>
        ) : null}
      </footer>
    </main>
  );
}

type IconComponent = LucideIcon;

function Stat({
  icon: Icon,
  label,
  value,
}: {
  icon: IconComponent;
  label: string;
  value: number;
}) {
  return (
    <div className="stat">
      <Icon size={18} aria-hidden="true" />
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function AuthPanel({
  userEmail,
  onLogin,
  onLogout,
}: {
  userEmail: string | null;
  onLogin: (email: string, password: string) => void;
  onLogout: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (email.trim() && password) {
      onLogin(email.trim(), password);
    }
  }

  if (userEmail) {
    return (
      <div className="auth-panel">
        <span>{userEmail}</span>
        <button className="logout-button" type="button" onClick={onLogout}>
          Déconnexion
        </button>
      </div>
    );
  }

  return (
    <form className="auth-panel" onSubmit={submitForm}>
      <input
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="Email admin"
        type="email"
      />
      <input
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        placeholder="Mot de passe"
        type="password"
      />
      <button type="submit">Connexion</button>
    </form>
  );
}

function AddGameForm({
  isDisabled,
  isSubmitting,
  onAdd,
}: {
  isDisabled: boolean;
  isSubmitting: boolean;
  onAdd: (
    title: string,
    support: string,
    platforms: string[],
    status: GameStatus,
    completedOnce: boolean,
    collectionStatus: CollectionStatus,
  ) => Promise<boolean>;
}) {
  const [title, setTitle] = useState("");
  const [support, setSupport] = useState("");
  const [status, setStatus] = useState<GameStatus>("todo");
  const [completedOnce, setCompletedOnce] = useState(false);
  const [collectionStatus, setCollectionStatus] = useState<CollectionStatus>("none");
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([]);
  const isCompletedOnceChecked = status === "done" || completedOnce;

  async function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedTitle = title.trim();
    const platforms = normalizePlatforms(selectedPlatforms);

    if (!trimmedTitle) {
      return;
    }

    const wasAdded = await onAdd(
      trimmedTitle,
      support,
      platforms,
      status,
      isCompletedOnceChecked,
      collectionStatus,
    );

    if (wasAdded) {
      setTitle("");
      setStatus("todo");
      setCompletedOnce(false);
      setCollectionStatus("none");
    }
  }

  return (
    <form className="add-form" onSubmit={submitForm}>
      <label>
        <span>Jeu</span>
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          disabled={isDisabled || isSubmitting}
          placeholder="Ex: Chrono Trigger"
        />
      </label>
      <label>
        <span>Version</span>
        <select
          value={support}
          onChange={(event) => setSupport(event.target.value)}
          disabled={isDisabled || isSubmitting}
        >
          <option value="">Aucune</option>
          {supportOptions.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Statut</span>
        <select
          value={status}
          onChange={(event) => {
            const nextStatus = event.target.value as GameStatus;
            setStatus(nextStatus);
            setCompletedOnce(nextStatus === "done" || completedOnce);
          }}
          disabled={isDisabled || isSubmitting}
        >
          {allStatuses
            .filter((currentStatus) => currentStatus !== "all")
            .map((currentStatus) => (
              <option key={currentStatus} value={currentStatus}>
                {statusLabels[currentStatus]}
              </option>
            ))}
        </select>
      </label>
      <label className="add-completed-toggle">
        <input
          checked={isCompletedOnceChecked}
          disabled={isDisabled || isSubmitting}
          type="checkbox"
          onChange={(event) => {
            setCompletedOnce(event.target.checked);

            if (!event.target.checked && status === "done") {
              setStatus("todo");
            }
          }}
        />
        <span>Déjà terminé</span>
      </label>
      <label>
        <span>Collection</span>
        <select
          value={collectionStatus}
          disabled={isDisabled || isSubmitting}
          onChange={(event) =>
            setCollectionStatus(event.target.value as CollectionStatus)
          }
        >
          {Object.entries(collectionLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <PlatformPicker
        disabled={isDisabled || isSubmitting}
        selectedPlatforms={selectedPlatforms}
        onChange={setSelectedPlatforms}
      />
      <button type="submit" disabled={isDisabled || isSubmitting}>
        <Plus size={18} aria-hidden="true" />
        {isSubmitting ? "Ajout..." : "Ajouter"}
      </button>
    </form>
  );
}

function CoverPicker({
  images,
  selectedImage,
  onSelect,
}: {
  images: string[];
  selectedImage: string;
  onSelect: (image: string) => void;
}) {
  return (
    <div
      className="cover-picker"
      role="radiogroup"
      aria-label="Choix de l’image"
    >
      {images.map((image, index) => (
        <button
          key={image}
          className={selectedImage === image ? "selected" : ""}
          type="button"
          role="radio"
          aria-checked={selectedImage === image}
          onClick={() => onSelect(image)}
        >
          <img src={image} alt={`Proposition ${index + 1}`} loading="lazy" />
          <span>{index === 0 ? "Image principale" : `Image ${index + 1}`}</span>
        </button>
      ))}
    </div>
  );
}

function GameCard({
  game,
  canDelete,
  onDelete,
  onSelect,
}: {
  game: Game;
  canDelete: boolean;
  onDelete: () => void;
  onSelect: () => void;
}) {
  const StatusIcon = statusIcons[game.status];
  const statusLabel = getDisplayStatusLabel(game);

  return (
    <article className="game-card">
      {canDelete ? (
        <button
          className="icon-button delete-card-button"
          type="button"
          onClick={onDelete}
          title="Supprimer"
        >
          <Trash2 size={18} aria-label="Supprimer" />
        </button>
      ) : null}
      <button className="cover-button" type="button" onClick={onSelect}>
        <img src={game.cover} alt="" loading="lazy" />
      </button>
      <div className="game-card-body">
        <div>
          <div className="game-card-status-row">
            <span className={`status-pill ${game.status}`}>
              <StatusIcon size={15} aria-hidden="true" />
              {statusLabel}
            </span>
            <div className="game-card-status-icons">
              {game.status === "todo" && hasBeenCompleted(game) ? (
                <span className="completion-trophy">
                  <CheckCircle2 size={18} aria-label="Déjà terminé" />
                </span>
              ) : null}
              {game.collectionStatus && game.collectionStatus !== "none" ? (
                game.collectionStatus === "owned" ? (
                  <span
                    className="collection-tag owned"
                    title={collectionLabels.owned}
                    aria-label={collectionLabels.owned}
                  >
                    <PackageCheck size={15} aria-hidden="true" />
                  </span>
                ) : (
                  <a
                    className="collection-tag wanted"
                    href={getVintedSearchUrl(game)}
                    target="_blank"
                    rel="noreferrer"
                    title="Rechercher sur Vinted"
                    aria-label={`Rechercher ${game.title} sur Vinted`}
                  >
                    <ShoppingCart size={15} aria-hidden="true" />
                  </a>
                )
              ) : null}
            </div>
          </div>
          <h2>{game.title}</h2>
          <p>{game.description}</p>
        </div>
        <div className="meta-row">
          {getGameSupport(game) ? <span>{getGameSupport(game)}</span> : null}
          {getGameDevices(game).length ? <span>Sur {formatDevices(game)}</span> : null}
        </div>
      </div>
    </article>
  );
}

function GameDialog({
  game,
  canDelete,
  canEdit,
  onClose,
  onDelete,
  onFindCovers,
  onSave,
}: {
  game: Game;
  canDelete: boolean;
  canEdit: boolean;
  onClose: () => void;
  onDelete: () => void;
  onFindCovers: (title: string) => Promise<RawgPreview | null>;
  onSave: (game: Game) => Promise<boolean>;
}) {
  const StatusIcon = statusIcons[game.status];
  const statusLabel = getDisplayStatusLabel(game);
  const [draft, setDraft] = useState<Game>(() => ({
    ...game,
    platforms: getGameDevices(game),
    support: getGameSupport(game),
  }));
  const [coverPreview, setCoverPreview] = useState<RawgPreview | null>(null);
  const [isSearchingCovers, setIsSearchingCovers] = useState(false);
  const [isAutoSaving, setIsAutoSaving] = useState(false);
  const lastSavedSnapshot = useRef("");

  useEffect(() => {
    const nextDraft = {
      ...game,
      platforms: getGameDevices(game),
      support: getGameSupport(game),
    };
    setDraft(nextDraft);
    lastSavedSnapshot.current = getGameEditSnapshot(nextDraft);
    setCoverPreview(null);
  }, [game.id]);

  useEffect(() => {
    if (!canEdit || getGameEditSnapshot(draft) === lastSavedSnapshot.current) {
      return;
    }

    const saveTimer = window.setTimeout(() => {
      void persistDraft(draft);
    }, 700);

    return () => window.clearTimeout(saveTimer);
  }, [canEdit, draft]);

  async function searchCovers() {
    setIsSearchingCovers(true);
    const nextPreview = await onFindCovers(draft.title);
    setCoverPreview(nextPreview);
    setIsSearchingCovers(false);
  }

  function normalizeDraft(nextDraft: Game) {
    const devices = normalizePlatforms(nextDraft.platforms || []);
    const support = getGameSupport(nextDraft);

    return {
      ...nextDraft,
      support,
      platform: devices[0] || support || "Non défini",
      platforms: devices,
      completedOnce: nextDraft.status === "done" || nextDraft.completedOnce,
    };
  }

  async function persistDraft(nextDraft: Game) {
    const normalizedDraft = normalizeDraft(nextDraft);
    const snapshot = getGameEditSnapshot(normalizedDraft);

    if (snapshot === lastSavedSnapshot.current) {
      return;
    }

    setIsAutoSaving(true);
    const wasSaved = await onSave(normalizedDraft);
    setIsAutoSaving(false);

    if (wasSaved) {
      lastSavedSnapshot.current = snapshot;
    }
  }

  function saveChanges(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void persistDraft(draft);
  }

  async function closeDialog() {
    await persistDraft(draft);
    onClose();
  }

  function saveWithKeyboard(event: ReactKeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) {
      return;
    }

    const isTextarea = event.target instanceof HTMLTextAreaElement;
    if (isTextarea && !event.ctrlKey && !event.metaKey) {
      return;
    }

    if (event.target instanceof HTMLButtonElement) {
      return;
    }

    event.preventDefault();
    event.currentTarget.requestSubmit();
  }

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={() => void closeDialog()}
    >
      <section
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          className="icon-button close-button"
          type="button"
          onClick={() => void closeDialog()}
        >
          <XCircle size={22} aria-label="Fermer" />
        </button>
        <img className="dialog-cover" src={canEdit ? draft.cover : game.cover} alt="" />
        <div className="dialog-content">
          <span className={`status-pill ${game.status}`}>
            <StatusIcon size={15} aria-hidden="true" />
            {statusLabel}
          </span>
          {hasBeenCompleted(game) ? (
            <span className="completion-pill inline">
              <Trophy size={14} aria-hidden="true" />
              Terminé
            </span>
          ) : null}
          <h2 id="dialog-title">{game.title}</h2>
          <p>{game.description}</p>

          {canEdit ? (
            <form
              className="edit-form"
              onSubmit={saveChanges}
              onKeyDown={saveWithKeyboard}
            >
              <div className="edit-grid">
                <label>
                  <span>Titre</span>
                  <input
                    value={draft.title}
                    onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  />
                </label>
                <label>
                  <span>Statut</span>
                  <select
                    value={draft.status}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        status: event.target.value as GameStatus,
                        completedOnce:
                          event.target.value === "done" ? true : draft.completedOnce,
                      })
                    }
                  >
                    {allStatuses
                      .filter((status) => status !== "all")
                      .map((status) => (
                        <option key={status} value={status}>
                          {statusLabels[status]}
                        </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Version</span>
                  <input
                    value={draft.support || ""}
                    onChange={(event) =>
                      setDraft({ ...draft, support: event.target.value })
                    }
                  />
                </label>
              </div>
              <span className="edit-caption">Sur</span>
              <PlatformPicker
                selectedPlatforms={getGameDevices(draft)}
                onChange={(platforms) =>
                  setDraft({
                    ...draft,
                    platform: platforms[0] || getGameSupport(draft),
                    platforms,
                  })
                }
              />
              <label className="completed-toggle">
                <input
                  checked={Boolean(draft.completedOnce)}
                  type="checkbox"
                  onChange={(event) =>
                    setDraft({ ...draft, completedOnce: event.target.checked })
                  }
                />
                <span>Déjà terminé</span>
              </label>
              <label className="collection-field">
                <span>Collection</span>
                <select
                  value={draft.collectionStatus || "none"}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      collectionStatus: event.target.value as CollectionStatus,
                    })
                  }
                >
                  {Object.entries(collectionLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="note-field">
                <span>Note</span>
                <textarea
                  value={draft.personalNote}
                  onChange={(event) =>
                    setDraft({ ...draft, personalNote: event.target.value })
                  }
                />
              </label>
              <div className="edit-cover-field">
                <label>
                  <span>Image</span>
                  <input
                    type="url"
                    value={draft.cover}
                    onChange={(event) => setDraft({ ...draft, cover: event.target.value })}
                    placeholder="https://..."
                  />
                </label>
                <button
                  className="find-cover-button"
                  type="button"
                  disabled={isSearchingCovers}
                  onClick={() => void searchCovers()}
                >
                  <Search size={16} aria-hidden="true" />
                  {isSearchingCovers ? "Recherche..." : "Images RAWG"}
                </button>
              </div>
              {coverPreview?.images.length ? (
                <CoverPicker
                  images={coverPreview.images}
                  selectedImage={draft.cover}
                  onSelect={(cover) => setDraft({ ...draft, cover })}
                />
              ) : null}
              <button className="save-dialog-button" type="submit">
                <Save size={18} aria-hidden="true" />
                {isAutoSaving ? "Enregistrement..." : "Enregistrer"}
              </button>
            </form>
          ) : (
            <dl className="detail-list">
              <div>
                <dt>Version</dt>
                <dd>{getGameSupport(game) || "Non définie"}</dd>
              </div>
              <div>
                <dt>Sur</dt>
                <dd>{getGameDevices(game).length ? formatDevices(game) : "Non défini"}</dd>
              </div>
              <div>
                <dt>Sortie</dt>
                <dd>
                  <CalendarDays size={15} aria-hidden="true" />
                  {formatDate(game.released)}
                </dd>
              </div>
              <div>
                <dt>Studio</dt>
                <dd>{game.developer}</dd>
              </div>
              <div>
                <dt>Éditeur</dt>
                <dd>{game.publisher}</dd>
              </div>
              <div>
                <dt>Genres</dt>
                <dd>{game.genres.length ? game.genres.join(", ") : "Inconnus"}</dd>
              </div>
            </dl>
          )}

          <div className="tag-list">
            {game.genres.map((genre) => (
              <span key={genre}>{genre}</span>
            ))}
          </div>

          <blockquote>{game.personalNote}</blockquote>

          {game.rawgUrl ? (
            <a className="source-link" href={game.rawgUrl} target="_blank" rel="noreferrer">
              Source RAWG
              <ExternalLink size={15} aria-hidden="true" />
            </a>
          ) : null}

          {canDelete ? (
            <button className="delete-dialog-button" type="button" onClick={onDelete}>
              <Trash2 size={18} aria-hidden="true" />
              Supprimer du backlog
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function formatDate(value: string) {
  if (!value) {
    return "Inconnue";
  }

  return new Intl.DateTimeFormat("fr-FR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date(`${value}T00:00:00`));
}

function matchesGameStatusFilter(game: Game, status: GameStatus | "all") {
  if (status === "all") {
    return true;
  }

  if (status === "done") {
    return game.status === "done" || hasBeenCompleted(game);
  }

  return game.status === status;
}

function getDisplayStatusLabel(game: Game) {
  if (game.status === "todo" && hasBeenCompleted(game)) {
    return "À refaire";
  }

  return statusLabels[game.status];
}

function readLocalGames() {
  try {
    const savedGames = localStorage.getItem(LOCAL_GAMES_KEY);
    if (!savedGames) {
      return [];
    }

    return JSON.parse(savedGames) as Game[];
  } catch {
    return [];
  }
}

function readDeletedGameIds() {
  try {
    const savedIds = localStorage.getItem(DELETED_GAMES_KEY);
    if (!savedIds) {
      return [];
    }

    return JSON.parse(savedIds) as string[];
  } catch {
    return [];
  }
}

function PlatformPicker({
  disabled = false,
  selectedPlatforms,
  onChange,
}: {
  disabled?: boolean;
  selectedPlatforms: string[];
  onChange: (platforms: string[]) => void;
}) {
  function togglePlatform(platform: string) {
    if (selectedPlatforms.includes(platform)) {
      onChange(selectedPlatforms.filter((currentPlatform) => currentPlatform !== platform));
      return;
    }

    onChange([...selectedPlatforms, platform]);
  }

  return (
    <div className="platform-picker" aria-label="Consoles">
      {deviceOptions.map((platform) => (
        <label key={platform}>
          <input
            checked={selectedPlatforms.includes(platform)}
            disabled={disabled}
            type="checkbox"
            onChange={() => togglePlatform(platform)}
          />
          <span>{platform}</span>
        </label>
      ))}
    </div>
  );
}

function getGameDevices(game: Game) {
  const support = getGameSupport(game);
  const explicitDevices = game.platforms?.length ? game.platforms : [];
  const legacyDevices = game.platform && game.platform !== support ? [game.platform] : [];
  const devices = normalizePlatforms(
    explicitDevices.length ? explicitDevices : legacyDevices,
  ).map((device) => deviceAliases[device] || device);

  return devices.filter(
    (device) =>
      device !== "Non défini" && (deviceOptions.includes(device) || device !== support),
  );
}

function getGameSupport(game: Game) {
  if (game.support !== undefined) {
    return game.support.trim();
  }

  return game.platform === "Non défini" ? "" : game.platform;
}

function formatDevices(game: Game) {
  return getGameDevices(game).join(", ");
}

function normalizePlatforms(platforms: string[]) {
  return Array.from(
    new Set(
      platforms
        .map((platform) => platform.trim())
        .filter((platform) => platform && platform !== "Non défini"),
    ),
  );
}

function toGameUpdateRow(game: Game) {
  const devices = getGameDevices(game);
  const support = getGameSupport(game);

  return {
    status: game.status,
    title: game.title,
    completed_once: hasBeenCompleted(game),
    collection_status: game.collectionStatus || "none",
    support,
    platform: devices[0] || support || "Non défini",
    platforms: devices,
    personal_note: game.personalNote,
    cover: game.cover,
  };
}

function getGameEditSnapshot(game: Game) {
  return JSON.stringify(toGameUpdateRow(game));
}

function hasBeenCompleted(game: Game) {
  return Boolean(game.completedOnce || game.status === "done");
}

function getVintedSearchUrl(game: Game) {
  const searchTerms = [game.title, getGameSupport(game)].filter(Boolean).join(" ");
  return `https://www.vinted.fr/catalog?search_text=${encodeURIComponent(searchTerms)}`;
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function getCurrentRoute() {
  return window.location.hash.replace("#/", "") === "admin" ? "admin" : "public";
}

function readUrlFilter(name: string, fallback: string) {
  return new URLSearchParams(window.location.search).get(name)?.trim() || fallback;
}

function readStatusFilter(): GameStatus | "all" {
  const status = readUrlFilter("status", "all");
  return status === "todo" || status === "playing" || status === "done"
    ? status
    : "all";
}

function readCollectionFilter(): CollectionStatus | "all" {
  const status = readUrlFilter("collection", "all");
  return status === "none" || status === "wanted" || status === "owned"
    ? status
    : "all";
}

function updateUrlFilter(
  url: URL,
  name: string,
  value: string,
  defaultValue: string,
) {
  if (!value || value === defaultValue) {
    url.searchParams.delete(name);
    return;
  }

  url.searchParams.set(name, value);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
