import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import Codeblock from './codeblock/Codeblock.jsx';
import LyreCodeblock from './codeblock/LyreCodeblock.jsx';
import PlayableJsCodeblock from './codeblock/PlayableJsCodeblock.jsx';
import TabbedCodeblock from './codeblock/TabbedCodeblock.jsx';
import { loadCodeBlock } from '../../toolbox/slides/progressTracker.js';
import { parseMarkdown } from '../../toolbox/slides/slideParser.js';
import SlideNavigator from './SlideNavigator.jsx';
import InfoPlaque from './KeyboardShortcutsModal.jsx';
import { SLIDES } from '../../toolbox/slides/slides.js';
import { trackEvent, usePageView } from '../../toolbox/analytics.js';
import WaveSuperposition from './WaveSuperposition.jsx';
import HarmonicBuilder from './HarmonicBuilder.jsx';
import SpectrumAnalyzer from './SpectrumAnalyzer.jsx';
import SynthesisDiagram from './SynthesisDiagram.jsx';
import SineWaveVisualizer from './SineWaveVisualizer.jsx';
import InlineAudioPlayer from './InlineAudioPlayer.jsx';

function resolveAudioPath(src) {
  if (src.startsWith('http://') || src.startsWith('https://')) {
    return src;
  }

  const isDev = import.meta.env.DEV;
  if (isDev) {
    if (src.startsWith('/')) {
      return encodeURI(`/@fs${src}`);
    }
    const cleanPath = src.replace(/^course\//, '').replace(/^(\.\.\/)+/, '');
    const absolutePath = `${__WORKSPACE_ROOT__}/${cleanPath}`;
    return encodeURI(`/@fs${absolutePath}`);
  } else {
    if (src.includes('/public/')) {
      const publicIndex = src.indexOf('/public/');
      return encodeURI(src.substring(publicIndex + '/public'.length));
    }
    return encodeURI(src);
  }
}

function processContentWithAudio(htmlContent, keyPrefix = '') {
  const audioPlayerRegex = /<audio-player data-src="([^"]+)"><\/audio-player>/g;
  const parts = [];
  let lastIndex = 0;
  let match;
  let audioIndex = 0;

  while ((match = audioPlayerRegex.exec(htmlContent)) !== null) {
    if (match.index > lastIndex) {
      const htmlPart = htmlContent.substring(lastIndex, match.index);
      parts.push(
        <span key={`${keyPrefix}text-${lastIndex}`} dangerouslySetInnerHTML={{ __html: htmlPart }} />
      );
    }

    const audioSrc = match[1];
    const resolvedSrc = resolveAudioPath(audioSrc);
    parts.push(<InlineAudioPlayer key={`${keyPrefix}audio-${audioIndex}`} src={resolvedSrc} />);
    audioIndex++;
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < htmlContent.length) {
    const htmlPart = htmlContent.substring(lastIndex);
    parts.push(
      <span key={`${keyPrefix}text-${lastIndex}`} dangerouslySetInnerHTML={{ __html: htmlPart }} />
    );
  }

  return parts.length > 0 ? parts : <span dangerouslySetInnerHTML={{ __html: htmlContent }} />;
}

function CollapsibleParagraph({ content }) {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div
      className="text-gray-700 text-left cursor-pointer select-none"
      onClick={() => setIsExpanded(!isExpanded)}
    >
      <span className="inline-block w-4 mr-2 text-gray-400">
        {isExpanded ? '−' : '+'}
      </span>
      {isExpanded ? (
        <span>{processContentWithAudio(content, 'collapsible-expanded')}</span>
      ) : (
        <span className="text-gray-500">
          <span dangerouslySetInnerHTML={{ __html: content.split(' ').slice(0, 10).join(' ') }} />
          {content.split(' ').length > 10 && '... '}
          <span className="text-indigo-400 text-sm">(click to expand)</span>
        </span>
      )}
    </div>
  );
}

function joinUrlFs(path) {
  const isDev = import.meta.env.DEV;

  if (isDev) {
    if (path.startsWith('/')) {
      return encodeURI(`/@fs${path}`);
    }
    const upMatch = path.match(/^((?:\.\.\/)+)/);
    const upCount = upMatch ? upMatch[1].length / 3 : 0;
    const rest = path.replace(/^(\.\.\/)+/, '').replace(/^\.\//, '');
    const rootParts = __WORKSPACE_ROOT__.split('/');
    const base = rootParts.slice(0, rootParts.length - upCount).join('/');
    const absolutePath = `${base}/${rest}`;
    return encodeURI(`/@fs${absolutePath}`);
  } else {
    if (path.startsWith('../lang/')) {
      return encodeURI(`/lang-docs/${path.slice('../lang/'.length)}`);
    }
    if (path.includes('/notes/')) {
      const notesIndex = path.indexOf('/notes/');
      return encodeURI(path.substring(notesIndex));
    }
    if (path.startsWith('/src/assets/')) {
      return encodeURI(path.replace('/src/assets/', '/assets/'));
    }
    return encodeURI(`/notes/${path.replace(/^(\.\.\/)+/, '')}`);
  }
}

export default function SlideExperimental({ initialMarkdownPath, stripMermaid = false }) {
  const [mdPath, setMdPath] = useState(initialMarkdownPath);
  const [displayPath, setDisplayPath] = useState(initialMarkdownPath);
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [slugToPathMap, setSlugToPathMap] = useState({});
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);

  const handleNextRef = useRef();
  const handleBackRef = useRef();
  const handleHomeRef = useRef();
  const handleEndRef = useRef();

  const extractSlideIndex = (path) => {
    const filename = path.split('/').pop();
    const match = filename.match(/^(\d+)\s+/);
    return match ? parseInt(match[1]) + 1 : null;
  };

  const pathToSlug = (path) => {
    const filename = path.split('/').pop();
    const nameWithoutExt = filename.replace(/\.md$/, '');
    const nameWithoutNumber = nameWithoutExt.replace(/^\d+\s+/, '');
    return nameWithoutNumber
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  };

  const slugToPath = (slug) => {
    return SLIDES.find(slide => pathToSlug(slide.path) === slug)?.path;
  };

  const getCurriculumFromPath = (path) => {
    if (path.includes('/Lyre/')) return 'Lyre';
    if (path.includes('/drafts/')) return 'drafts';
    return null;
  };

  const getSlidesForCurriculum = (curriculum) => {
    if (!curriculum) return SLIDES;
    return SLIDES.filter(slide => slide.path.includes(`/${curriculum}/`));
  };

  const updateUrl = (path) => {
    const slug = pathToSlug(path);
    setSlugToPathMap(prev => ({ ...prev, [slug]: path }));
    const hash = '#' + slug;
    window.history.pushState({ slidePath: path }, '', hash);
  };

  const handleBrowserNavigation = useCallback((event) => {
    if (event.state && event.state.slidePath) {
      setMdPath(event.state.slidePath);
      setDisplayPath(event.state.slidePath);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (window.location.hash) {
      const slug = window.location.hash.slice(1);
      const pathFromSlug = slugToPath(slug);
      if (pathFromSlug) {
        setMdPath(pathFromSlug);
        setDisplayPath(pathFromSlug);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (slugToPathMap[slug]) {
        setMdPath(slugToPathMap[slug]);
        setDisplayPath(slugToPathMap[slug]);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, [slugToPathMap]);

  useEffect(() => {
    window.addEventListener('popstate', handleBrowserNavigation);
    window.addEventListener('hashchange', handleBrowserNavigation);
    return () => {
      window.removeEventListener('popstate', handleBrowserNavigation);
      window.removeEventListener('hashchange', handleBrowserNavigation);
    };
  }, [handleBrowserNavigation]);

  useEffect(() => {
    if (window.location.hash) {
      const slug = window.location.hash.slice(1);
      const pathFromSlug = slugToPath(slug);
      if (pathFromSlug) {
        setMdPath(pathFromSlug);
        setDisplayPath(pathFromSlug);
      } else if (slugToPathMap[slug]) {
        setMdPath(slugToPathMap[slug]);
        setDisplayPath(slugToPathMap[slug]);
      }
    } else if (mdPath) {
      updateUrl(mdPath);
    }
  }, []);

  useEffect(() => {
    if (mdPath) {
      const slug = pathToSlug(mdPath);
      setSlugToPathMap(prev => ({ ...prev, [slug]: mdPath }));
    }
  }, [mdPath]);

  useEffect(() => {
    if (!mdPath) return;
    const curriculum = getCurriculumFromPath(mdPath);
    if (!curriculum) return;
    localStorage.setItem(`lyre-last-slide-${curriculum}`, mdPath);
  }, [mdPath]);

  const parsed = useMemo(() => parseMarkdown(content || ''), [content]);

  const slideIndex = useMemo(() => {
    if (!mdPath) return null;
    const currentIndex = extractSlideIndex(mdPath);
    if (currentIndex === null) return null;
    const curriculum = getCurriculumFromPath(mdPath);
    const curriculumSlides = getSlidesForCurriculum(curriculum);
    return { current: currentIndex, total: curriculumSlides.length };
  }, [mdPath]);

  const currentChapter = useMemo(() => {
    if (!mdPath) return null;
    const slide = SLIDES.find(s => mdPath.endsWith(s.path.replace('./notes/Lyre/', '')));
    return slide?.chapter || null;
  }, [mdPath]);

  const slideSlug = pathToSlug(mdPath);
  const slideName = mdPath.split('/').pop().replace(/\.md$/, '').replace(/^\d+\s+/, '');

  usePageView(`/walkthrough/${slideSlug}`, slideName);

  useEffect(() => {
    trackEvent('slide_view', {
      curriculum: getCurriculumFromPath(mdPath),
      chapter: currentChapter,
      slide_index: extractSlideIndex(mdPath),
      slide_slug: slideSlug
    });
  }, [mdPath]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!displayPath) return;
      setLoading(true);
      setError(null);
      try {
        const url = joinUrlFs(displayPath);
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Failed to fetch: ${res.status} ${res.statusText}`);
        const text = await res.text();
        const processed = stripMermaid
          ? text.replace(/```mermaid[\s\S]*?```/g, '\n_— diagram —_\n')
          : text;
        if (!cancelled) setContent(processed);
      } catch (e) {
        if (!cancelled) setError(e.message || String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [displayPath, stripMermaid]);

  const handleNext = () => {
    const { nextHref } = parsed;
    if (!nextHref) return;
    const idx = mdPath.indexOf('/notes/');
    const repoRoot = idx >= 0 ? mdPath.slice(0, idx) : mdPath.substring(0, mdPath.lastIndexOf('/'));
    const mdDir = mdPath.substring(0, mdPath.lastIndexOf('/'));
    let target = nextHref;
    try { target = decodeURIComponent(nextHref); } catch { }

    let nextAbs;
    if (target.startsWith('/')) {
      nextAbs = `${repoRoot}${target}`;
    } else if (target.startsWith('notes/')) {
      nextAbs = `${repoRoot}/${target}`;
    } else {
      nextAbs = `${mdDir}/${target}`;
    }

    const currentCurriculum = getCurriculumFromPath(mdPath);
    const nextCurriculum = getCurriculumFromPath(nextAbs);
    if (currentCurriculum !== nextCurriculum) return;

    setMdPath(nextAbs);
    setDisplayPath(nextAbs);
    updateUrl(nextAbs);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBack = () => {
    const { backHref } = parsed;
    if (!backHref) return;
    const idx = mdPath.indexOf('/notes/');
    const repoRoot = idx >= 0 ? mdPath.slice(0, idx) : mdPath.substring(0, mdPath.lastIndexOf('/'));
    const mdDir = mdPath.substring(0, mdPath.lastIndexOf('/'));
    let target = backHref;
    try { target = decodeURIComponent(backHref); } catch { }

    let backAbs;
    if (target.startsWith('/')) {
      backAbs = `${repoRoot}${target}`;
    } else if (target.startsWith('notes/')) {
      backAbs = `${repoRoot}/${target}`;
    } else {
      backAbs = `${mdDir}/${target}`;
    }

    const currentCurriculum = getCurriculumFromPath(mdPath);
    const backCurriculum = getCurriculumFromPath(backAbs);
    if (currentCurriculum !== backCurriculum) return;

    setMdPath(backAbs);
    setDisplayPath(backAbs);
    updateUrl(backAbs);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSkip = () => {
    const { skipHref } = parsed;
    if (!skipHref) return;
    const idx = mdPath.indexOf('/notes/');
    const repoRoot = idx >= 0 ? mdPath.slice(0, idx) : mdPath.substring(0, mdPath.lastIndexOf('/'));
    const mdDir = mdPath.substring(0, mdPath.lastIndexOf('/'));
    let target = skipHref;
    try { target = decodeURIComponent(skipHref); } catch { }

    let skipAbs;
    if (target.startsWith('/')) {
      skipAbs = `${repoRoot}${target}`;
    } else if (target.startsWith('notes/')) {
      skipAbs = `${repoRoot}/${target}`;
    } else {
      skipAbs = `${mdDir}/${target}`;
    }

    setMdPath(skipAbs);
    setDisplayPath(skipAbs);
    updateUrl(skipAbs);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleHome = () => {
    if (SLIDES.length === 0) return;
    const curriculum = getCurriculumFromPath(mdPath);
    const curriculumSlides = getSlidesForCurriculum(curriculum);
    if (curriculumSlides.length === 0) return;
    const firstSlide = curriculumSlides[0].path;
    setMdPath(firstSlide);
    setDisplayPath(firstSlide);
    updateUrl(firstSlide);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleEnd = () => {
    if (SLIDES.length === 0) return;
    const curriculum = getCurriculumFromPath(mdPath);
    const curriculumSlides = getSlidesForCurriculum(curriculum);
    if (curriculumSlides.length === 0) return;
    const lastSlide = curriculumSlides[curriculumSlides.length - 1].path;
    setMdPath(lastSlide);
    setDisplayPath(lastSlide);
    updateUrl(lastSlide);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCurriculumSwitch = () => {
    const currentCurriculum = getCurriculumFromPath(mdPath);
    const targetCurriculum = currentCurriculum === 'Lyre' ? 'drafts' : 'Lyre';

    const lastVisitedSlide = localStorage.getItem(`lyre-last-slide-${targetCurriculum}`);

    if (lastVisitedSlide && SLIDES.some(slide => slide.path === lastVisitedSlide)) {
      setMdPath(lastVisitedSlide);
      setDisplayPath(lastVisitedSlide);
      updateUrl(lastVisitedSlide);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      const targetSlides = getSlidesForCurriculum(targetCurriculum);
      if (targetSlides.length === 0) return;
      const firstSlide = targetSlides[0].path;
      setMdPath(firstSlide);
      setDisplayPath(firstSlide);
      updateUrl(firstSlide);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    handleNextRef.current = handleNext;
    handleBackRef.current = handleBack;
    handleHomeRef.current = handleHome;
    handleEndRef.current = handleEnd;
  });

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleBackRef.current?.();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNextRef.current?.();
      } else if (e.key === 'Home') {
        e.preventDefault();
        handleHomeRef.current?.();
      } else if (e.key === 'End') {
        e.preventDefault();
        handleEndRef.current?.();
      } else if (e.key === '.') {
        e.preventDefault();
        setHelpModalOpen(true);
      } else if (e.key === '/') {
        e.preventDefault();
        setNavigatorOpen(prev => !prev);
      } else if (e.key === 'Insert') {
        e.preventDefault();
        const allTextareas = document.querySelectorAll('textarea');
        const firstEditableEditor = Array.from(allTextareas).find(ta => !ta.readOnly);
        if (firstEditableEditor) {
          firstEditableEditor.focus();
        }
      } else if (e.key === 'p') {
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return (
    <div className="bg-white/70 backdrop-blur shadow-sm relative" style={{ padding: '32px 32px 32px 32px' }}>
      <style>{`
        .nav-button {
          text-decoration: underline;
          transition: all 0.2s;
        }
        .skip-tooltip-container {
          position: relative;
          display: inline-flex;
        }
        .skip-tooltip {
          position: absolute;
          bottom: 100%;
          right: 0;
          margin-bottom: 8px;
          padding: 6px 10px;
          background: rgba(0, 0, 0, 0.8);
          color: white;
          font-size: 12px;
          border-radius: 4px;
          white-space: nowrap;
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.2s;
        }
        .skip-tooltip-container:hover .skip-tooltip {
          opacity: 1;
        }
        .slide-index {
          cursor: pointer;
          transition: color 0.2s;
          color: #9ca3af;
        }
        .slide-index:hover {
          color: #6366f1;
        }
      `}</style>
      {/* Curriculum Switcher */}
      {getCurriculumFromPath(mdPath) && (
        <div
          className="absolute -top-2 right-20 bg-white/80 backdrop-blur px-3 py-2 shadow-sm cursor-pointer hover:opacity-80 transition-opacity"
          onClick={handleCurriculumSwitch}
        >
          {getCurriculumFromPath(mdPath) === 'Lyre' ? (
            <svg width="18" height="22" viewBox="0 0 24 24" fill="none" stroke="#6D28D9" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 19l7-7 3 3-7 7-3-3z" />
              <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
              <path d="M2 2l7.586 7.586" />
            </svg>
          ) : (
            <svg width="18" height="22" viewBox="0 0 24 24" fill="none" stroke="#6D28D9" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
            </svg>
          )}
        </div>
      )}

      {/* Help Tab */}
      <div
        className="absolute bottom-8 -right-2 bg-white/80 backdrop-blur px-3 py-2 shadow-sm cursor-pointer hover:opacity-80 transition-opacity flex items-center"
        onClick={() => setHelpModalOpen(true)}
        style={{
          fontFamily: 'Nunito, sans-serif',
          fontSize: '16px',
          fontWeight: 700,
          color: '#6366f1',
          lineHeight: '16px'
        }}
      >
        .
      </div>

      {/* Logo Tab */}
      <div
        className="absolute -top-2 right-8 bg-white/80 backdrop-blur px-3 py-2 shadow-sm cursor-pointer hover:opacity-80 transition-opacity"
        onClick={() => window.location.hash = ''}
      >
        <img
          src="/lyre-logo.png"
          alt="Lyre"
          className="w-4 h-auto"
        />
      </div>

      {loading && <div className="text-gray-500">Loading…</div>}
      {error && <div className="text-red-600">Error: {error}</div>}
      {!loading && !error && (
        <div className="px-6 sm:px-10 md:px-16">
          {parsed.title && (
            <h1 className="text-3xl font-bold text-left mb-8">
              {parsed.title}
              {currentChapter && <><span className="text-gray-400 text-xl font-normal"> / </span><span className="text-gray-400 text-base font-normal">{currentChapter}</span></>}
            </h1>
          )}
          <div className="space-y-6 text-left">
            {parsed.content.map((item, i) => {
              if (item.type === 'paragraph') {
                return <p key={i} className="text-gray-700 text-left">{processContentWithAudio(item.content, `p-${i}`)}</p>;
              } else if (item.type === 'collapsible') {
                return <CollapsibleParagraph key={i} content={item.content} />;
              } else if (item.type === 'list') {
                return (
                  <ul key={i} className="text-gray-700 text-left list-disc list-inside space-y-1 ml-8">
                    {item.items.map((listItem, j) => (
                      <li key={j}>{processContentWithAudio(listItem, `li-${i}-${j}`)}</li>
                    ))}
                  </ul>
                );
              } else if (item.type === 'blockquote') {
                return (
                  <blockquote key={i} className="border-l-4 border-gray-300 pl-4 italic text-gray-600 text-left">
                    <p>{processContentWithAudio(item.content, `bq-${i}`)}</p>
                  </blockquote>
                );
              } else if (item.type === 'indented') {
                return (
                  <div key={i} className="ml-8 text-gray-700 text-left whitespace-pre-line">
                    <div>{processContentWithAudio(item.content, `ind-${i}`)}</div>
                  </div>
                );
              } else if (item.type === 'header') {
                const HeaderTag = `h${item.level}`;
                const headerClass = item.level === 2 ? "text-xl font-semibold text-gray-800 mt-6 mb-4" :
                  item.level === 3 ? "text-lg font-medium text-gray-700 mt-4 mb-3" :
                    "text-base font-medium text-gray-600 mt-3 mb-2";
                return <HeaderTag key={i} className={headerClass}>{processContentWithAudio(item.text, `h-${i}`)}</HeaderTag>;
              } else if (item.type === 'hr') {
                return <hr key={i} className="border-gray-300 my-6" />;
              } else if (item.type === 'wave-superposition') {
                return <WaveSuperposition key={i} />;
              } else if (item.type === 'harmonic-builder') {
                return <HarmonicBuilder key={i} />;
              } else if (item.type === 'spectrum-analyzer') {
                const audioSrc = item.audioSrc ? resolveAudioPath(item.audioSrc) : null;
                return <SpectrumAnalyzer key={i} audioSrc={audioSrc} presetMarkers={item.presetMarkers} />;
              } else if (item.type === 'synthesis-diagram') {
                return <div key={i} className="flex justify-center"><SynthesisDiagram /></div>;
              } else if (item.type === 'sine-wave-visualizer') {
                return <SineWaveVisualizer key={i} />;
              } else if (item.type === 'image') {
                const resolveImagePath = (src) => {
                  if (src.startsWith('http://') || src.startsWith('https://')) {
                    return src;
                  }
                  return joinUrlFs(src);
                };
                return (
                  <img
                    key={i}
                    src={resolveImagePath(item.src)}
                    alt={item.alt}
                    className="max-w-full h-auto my-6 mx-auto"
                  />
                );
              } else if (item.type === 'codeblock-group') {
                const savedCodes = item.blocks.map(block =>
                  parsed.slideId ? loadCodeBlock(parsed.slideId, block.code) : null
                );
                return (
                  <TabbedCodeblock
                    key={i}
                    blocks={item.blocks}
                    savedCodes={savedCodes}
                    groupPlayable={item.playable}
                    slideId={parsed.slideId}
                    blockIndex={i}
                    testComment={item.testComment}
                  />
                );
              } else if (item.type === 'codeblock') {
                if (item.playable) {
                  return (
                    <PlayableJsCodeblock
                      key={i}
                      code={item.code}
                      readOnly={false}
                      slideId={parsed.slideId}
                      blockIndex={i}
                    />
                  );
                } else if (item.language === 'lyre') {
                  return (
                    <LyreCodeblock
                      key={i}
                      code={item.code}
                      showContainer={true}
                      version={item.version}
                    />
                  );
                } else {
                  const savedCode = parsed.slideId ? loadCodeBlock(parsed.slideId, item.code) : null;

                  return (
                    <Codeblock
                      key={i}
                      code={item.code}
                      savedCode={savedCode}
                      slideId={parsed.slideId}
                      blockIndex={i}
                      testComment={item.testComment}
                      hints={item.hints}
                    />
                  );
                }
              }
              return null;
            })}
          </div>
          {(parsed.backHref || parsed.nextHref || parsed.skipHref) && (
            <div className="flex justify-between items-center" style={{ marginTop: '48px' }}>
              {parsed.backHref ? (
                <button
                  onClick={handleBack}
                  className="inline-flex items-center font-semibold nav-button"
                  style={{
                    gap: '8px', padding: '12px 24px',
                    background: 'transparent', border: '1px solid rgba(99, 102, 241, 0.3)',
                    color: '#6366f1', fontFamily: 'Nunito, sans-serif',
                    fontWeight: 600, cursor: 'pointer'
                  }}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '20px', height: '20px' }}>
                    <path d="M15 19l-7-7 7-7" />
                  </svg>
                  {parsed.backText || 'Back'}
                </button>
              ) : (
                <div />
              )}
              {slideIndex && (
                <div
                  className="slide-index"
                  onClick={() => setNavigatorOpen(true)}
                  style={{
                    position: 'absolute',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    fontFamily: 'Nunito, sans-serif',
                    fontSize: '14px',
                    fontWeight: 600
                  }}
                >
                  {slideIndex.current}/{slideIndex.total}
                </div>
              )}
              {parsed.nextHref && (
                <div className="inline-flex">
                  <button
                    onClick={handleNext}
                    className="inline-flex items-center font-semibold nav-button"
                    style={{
                      gap: '8px',
                      padding: '12px 24px',
                      background: 'transparent',
                      border: '1px solid rgba(99, 102, 241, 0.3)',
                      color: '#6366f1',
                      fontFamily: 'Nunito, sans-serif',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    {parsed.nextText || 'Next'}
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '20px', height: '20px' }}>
                      <path d="M10 5l7 7-7 7" />
                    </svg>
                  </button>
                  {parsed.skipHref && (
                    <div className="skip-tooltip-container">
                      <button
                        onClick={handleSkip}
                        className="inline-flex items-center font-semibold nav-button"
                        style={{
                          padding: '12px',
                          background: 'transparent',
                          border: '1px solid rgba(99, 102, 241, 0.3)',
                          borderLeft: 'none',
                          color: '#6366f1',
                          fontFamily: 'Nunito, sans-serif',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '20px', height: '20px' }}>
                          <path d="M3 5l7 7-7 7" />
                          <path d="M10 5l7 7-7 7" />
                        </svg>
                      </button>
                      <span className="skip-tooltip">Skip exercises</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )
      }
      {
        navigatorOpen && createPortal(
          <SlideNavigator
            currentIndex={slideIndex?.current}
            currentCurriculum={getCurriculumFromPath(mdPath)}
            onNavigate={(path) => {
              setMdPath(path);
              setDisplayPath(path);
              updateUrl(path);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onPreview={(path) => {
              setDisplayPath(path);
            }}
            onClose={() => setNavigatorOpen(false)}
            onHome={() => handleHomeRef.current?.()}
            onEnd={() => handleEndRef.current?.()}
          />,
          document.body
        )
      }
      {
        helpModalOpen && createPortal(
          <InfoPlaque
            onClose={() => setHelpModalOpen(false)}
          />,
          document.body
        )
      }
    </div >
  );
}
