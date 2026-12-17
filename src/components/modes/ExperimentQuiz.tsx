import { knowledgeReason } from '../../utils/knowledgeHints';
import { StudyHeader, StudyResult, StudyBoard } from '../StudyControls';
import { useAnswerFeedback } from '../../utils/useAnswerFeedback';
import { correct as showCorrectFeedback } from '../../utils/quizFeedback';
import { AiTutorPanel } from '../ai/AiTutorPanel';
import { shuffleLearning } from '../../utils/learningChoices';
import { LearningPoint } from '../LearningPoint';
import { ChemicalText } from '../ChemicalText';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Category } from '../CategorySelector';
import { ScoreDisplay } from '../shared/ScoreDisplay';
import { QuizSummary } from '../shared/QuizSummary';
import { calculateScore, saveHighScore, getRangeKey, getScoreHistory, ScoreHistoryEntry } from '../../utils/scoreCalculator';
import { playFinishSound } from '../../utils/soundManager';
import { ExperimentCSVRow } from '../../utils/experimentParser';
import { playCorrect, playWrong } from '../../utils/soundManager';
import { getActiveUser, generateUUID, saveSessionLog, saveQuestionLogsForSession, pushRecRowToSheetRec, QuestionLog, SessionLog, RecRow } from '../../utils/sessionLogger';
import '../Quiz.css';

interface ExperimentQuizProps {
  experiments: ExperimentCSVRow[];
  category: Category;
  onBack: () => void;
  isShuffleMode?: boolean;
  quizSettings?: { orderMode?: 'sequential' | 'shuffle'; questionCountMode?: 'all' | 'batch-10' | 'batch-20' | 'batch-40'; startIndex?: number; allQuestionCount?: number | null };
  totalCount?: number;
  onNextRange?: () => void;
}

export const ExperimentQuiz: React.FC<ExperimentQuizProps> = ({ experiments, category, onBack, isShuffleMode = false, quizSettings, totalCount: _totalCount = 0, onNextRange }) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);
  const [showResult, setShowResult] = useState(false);
  const { acceptAnswer, resetAnswerFeedback } = useAnswerFeedback();
  const [score, setScore] = useState(0);
  const [totalAnswered, setTotalAnswered] = useState(0);
  const [isFinished, setIsFinished] = useState(false);
  const [pointScore, setPointScore] = useState(0);
  const [questionStartTime, setQuestionStartTime] = useState<number>(Date.now());
  const [lastQuestionId, setLastQuestionId] = useState<string | null>(null);
  const [consecutiveCount, setConsecutiveCount] = useState(0);
  const isProcessingRef = useRef(false);
  const questionLogsRef = useRef<QuestionLog[]>([]); // セッション内の問題ログ

  // 範囲フィルタリングとシャッフル処理
  const filteredExperiments = useMemo(() => {
    let filtered = [...experiments];

    // 範囲フィルタリング
    if (quizSettings?.questionCountMode && quizSettings.questionCountMode !== 'all' && quizSettings.startIndex !== undefined) {
      const start = quizSettings.startIndex - 1; // 画面の範囲は1始まり
      let end: number;
      if (quizSettings.questionCountMode === 'batch-10') {
        end = start + 10;
      } else if (quizSettings.questionCountMode === 'batch-20') {
        end = start + 20;
      } else if (quizSettings.questionCountMode === 'batch-40') {
        end = start + 40;
      } else {
        end = experiments.length;
      }
      filtered = filtered.slice(start, end);
    } else if (quizSettings?.questionCountMode === 'all' && quizSettings.allQuestionCount !== undefined && quizSettings.allQuestionCount !== null) {
      filtered = filtered.slice(0, quizSettings.allQuestionCount);
    }

    // シャッフルモード
    if (isShuffleMode) {
      const shuffled = [...filtered];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      return shuffled;
    }

    return filtered;
  }, [experiments, quizSettings, isShuffleMode]);

  // 実際に利用可能な問題数
  const actualAvailableQuestions = filteredExperiments.length;

  // 期待される問題数
  const expectedQuestions = useMemo(() => {
    if (quizSettings?.questionCountMode === 'all') {
      return quizSettings.allQuestionCount ?? actualAvailableQuestions;
    } else if (quizSettings?.questionCountMode === 'batch-10') {
      return Math.min(10, actualAvailableQuestions);
    } else if (quizSettings?.questionCountMode === 'batch-20') {
      return Math.min(20, actualAvailableQuestions);
    } else if (quizSettings?.questionCountMode === 'batch-40') {
      return Math.min(40, actualAvailableQuestions);
    }
    return actualAvailableQuestions;
  }, [quizSettings, actualAvailableQuestions]);

  const maxQuestions = Math.min(expectedQuestions, actualAvailableQuestions);

  const currentExperiment = filteredExperiments[currentIndex];
  const options = useMemo(() => currentExperiment ? shuffleLearning([
    currentExperiment.option1, currentExperiment.option2, currentExperiment.option3, currentExperiment.option4,
  ].map((text, index) => ({ text, id: index + 1 })).filter(option => option.text)) : [], [currentExperiment]);

  if (!currentExperiment && !isFinished) {
    return (
      <div className="quiz-container">
        <div className="quiz-header">
          <h1>{category === 'inorganic' ? 'Inorganic' : 'Organic'} Chemistry Drill</h1>
        </div>
        <div style={{ textAlign: 'center', color: '#ffffff', padding: '40px' }}>
          <p>問題データにエラーがあります。</p>
          <button className="back-button" onClick={onBack} style={{ marginTop: '20px' }}>
            Return
          </button>
        </div>
      </div>
    );
  }

  const handleAnswer = (selectedOption: number) => {
    if (isProcessingRef.current) return;
    if (showResult) return;
    if (!acceptAnswer()) return;

    isProcessingRef.current = true;
    setSelectedAnswer(selectedOption);
    setShowResult(true);

    const isCorrect = selectedOption === currentExperiment.correctAnswer;
    
    // 効果音を再生
    if (isCorrect) {
      showCorrectFeedback(false);
      playCorrect();
    } else {
      playWrong();
    }
    
    const currentQuestionKey = `${currentExperiment.question}-${currentIndex}`;
    const elapsedSeconds = (Date.now() - questionStartTime) / 1000;

    // 連続正解数の計算
    let newConsecutiveCount = 0;
    if (isCorrect && lastQuestionId === currentQuestionKey) {
      newConsecutiveCount = consecutiveCount + 1;
      setConsecutiveCount(newConsecutiveCount);
      setLastQuestionId(currentQuestionKey);
    } else if (isCorrect) {
      newConsecutiveCount = 1;
      setConsecutiveCount(1);
      setLastQuestionId(currentQuestionKey);
    } else {
      setConsecutiveCount(0);
      setLastQuestionId(null);
    }

    // スコア計算（得点表示モード）- 他のモードと同じ方法
    if (isCorrect) {
      const points = calculateScore(true, elapsedSeconds, newConsecutiveCount, isShuffleMode);
      setPointScore(prev => prev + points);
    }

    setSelectedAnswer(selectedOption);
    setShowResult(true);
    setTotalAnswered(prev => prev + 1);

    if (isCorrect) {
      setScore(prev => prev + 1);
    }

    // 問題ログを追加
    const getModeAndRangeKey = () => {
      const mode = `experiment-${category}`;
      const rangeKey = quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-10' 
        ? getRangeKey('batch-10', quizSettings.startIndex)
        : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-20'
        ? getRangeKey('batch-20', quizSettings.startIndex)
        : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-40'
        ? getRangeKey('batch-40', quizSettings.startIndex)
        : getRangeKey(quizSettings?.questionCountMode || 'all', undefined, quizSettings?.allQuestionCount);
      return { mode, rangeKey };
    };
    const { mode, rangeKey } = getModeAndRangeKey();
    const questionLog: QuestionLog = {
      questionId: `${mode}|${rangeKey}|${questionLogsRef.current.length}`,
      isCorrect,
      sourceQuestionId: currentExperiment.questionId,
      selectedChoice: options.find(option => option.id === selectedOption)?.text,
      correctChoice: options.find(option => option.id === currentExperiment.correctAnswer)?.text,
      presentedChoices: options.map(option => option.text),
      timestamp: Date.now(),
      mode,
      category,
    };
    questionLogsRef.current.push(questionLog);

    setTimeout(() => {
      isProcessingRef.current = false;
    }, 100);
  };

  const handleNext = () => {
    if (isProcessingRef.current) return;
    isProcessingRef.current = true;
    
    const getModeAndRangeKey = () => {
      const mode = `experiment-${category}`;
      const rangeKey = quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-10' 
        ? getRangeKey('batch-10', quizSettings.startIndex)
        : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-20'
        ? getRangeKey('batch-20', quizSettings.startIndex)
        : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-40'
        ? getRangeKey('batch-40', quizSettings.startIndex)
        : getRangeKey(quizSettings?.questionCountMode || 'all', undefined, quizSettings?.allQuestionCount);
      return { mode, rangeKey };
    };

    // 範囲内の問題数に合わせて終了判定
    if (totalAnswered >= maxQuestions) {
      // 最高記録を保存（モード×範囲ごとに分離）
      const { mode, rangeKey } = getModeAndRangeKey();
      saveHighScore(pointScore, score, totalAnswered, mode, rangeKey);
      
      // セッションログを保存
      const activeUser = getActiveUser();
      if (!activeUser) {
        console.error('Active user not found');
        return;
      }
      
      const sessionId = generateUUID();
      const now = Date.now();
      const dateStr = new Date(now).toISOString().split('T')[0];
      const sessionLog: SessionLog = {
        sessionId,
        userKey: activeUser.userKey,
        mode,
        category,
        rangeKey,
        correctCount: score,
        totalCount: totalAnswered,
        pointScore,
        timestamp: now,
        date: dateStr,
      };
      saveSessionLog(sessionLog);
      saveQuestionLogsForSession(sessionId, questionLogsRef.current);
      
      const recRow: RecRow = {
        userKey: activeUser.userKey,
        displayName: activeUser.displayName,
        mode,
        category,
        rangeKey,
        correctCount: score,
        totalCount: totalAnswered,
        pointScore,
        accuracy: totalAnswered > 0 ? score / totalAnswered : 0,
        date: dateStr,
        timestamp: now,
        isPublic: activeUser.isPublic,
      };
      pushRecRowToSheetRec(recRow, category).catch(err => console.warn('Failed to push rec row:', err));
      
      setIsFinished(true);
    } else if (currentIndex < filteredExperiments.length - 1) {
      setCurrentIndex(prev => prev + 1);
      setSelectedAnswer(null);
      resetAnswerFeedback();
      setShowResult(false);
      setQuestionStartTime(Date.now());
      // 次の問題が異なる場合は連続カウントをリセット
      const nextExperiment = filteredExperiments[currentIndex + 1];
      if (nextExperiment && `${nextExperiment.question}-${currentIndex + 1}` !== lastQuestionId) {
        setConsecutiveCount(0);
      }
    } else {
      // 最高記録を保存（モード×範囲ごとに分離）
      const { mode, rangeKey } = getModeAndRangeKey();
      saveHighScore(pointScore, score, totalAnswered, mode, rangeKey);
      
      // セッションログを保存
      const activeUser = getActiveUser();
      if (!activeUser) {
        console.error('Active user not found');
        return;
      }
      
      const sessionId = generateUUID();
      const now = Date.now();
      const dateStr = new Date(now).toISOString().split('T')[0];
      const sessionLog: SessionLog = {
        sessionId,
        userKey: activeUser.userKey,
        mode,
        category,
        rangeKey,
        correctCount: score,
        totalCount: totalAnswered,
        pointScore,
        timestamp: now,
        date: dateStr,
      };
      saveSessionLog(sessionLog);
      saveQuestionLogsForSession(sessionId, questionLogsRef.current);
      
      const recRow: RecRow = {
        userKey: activeUser.userKey,
        displayName: activeUser.displayName,
        mode,
        category,
        rangeKey,
        correctCount: score,
        totalCount: totalAnswered,
        pointScore,
        accuracy: totalAnswered > 0 ? score / totalAnswered : 0,
        date: dateStr,
        timestamp: now,
        isPublic: activeUser.isPublic,
      };
      pushRecRowToSheetRec(recRow, category).catch(err => console.warn('Failed to push rec row:', err));
      
      setIsFinished(true);
    }
    
    setTimeout(() => {
      isProcessingRef.current = false;
    }, 300);
  };

  // 結果画面が表示された時にfinish音声を再生
  useEffect(() => {
    if (isFinished && totalAnswered > 0) {
      console.log('[ExperimentQuiz] isFinished changed to true, playing finish sound');
      const getModeAndRangeKey = () => {
        const mode = `experiment-${category}`;
        const rangeKey = quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-10' 
          ? getRangeKey('batch-10', quizSettings.startIndex)
          : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-20'
          ? getRangeKey('batch-20', quizSettings.startIndex)
          : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-40'
          ? getRangeKey('batch-40', quizSettings.startIndex)
          : getRangeKey(quizSettings?.questionCountMode || 'all', undefined, quizSettings?.allQuestionCount);
        return { mode, rangeKey };
      };
      
      // 最高記録情報を取得（既に保存済み）
      const { mode, rangeKey } = getModeAndRangeKey();
      const history = mode && rangeKey ? getScoreHistory(mode, rangeKey) : getScoreHistory();
      const topScore = history.length > 0 ? history[0].score : 0;
      const isNewRecord = pointScore > topScore;
      const today = new Date().toISOString().split('T')[0];
      const top5 = history.slice(0, 5);
      const isRankIn = top5.some((entry: ScoreHistoryEntry) => {
        const entryDate = new Date(entry.date).toISOString().split('T')[0];
        return entry.score === pointScore && 
               entry.correctCount === score && 
               entry.totalCount === totalAnswered &&
               entryDate === today;
      });
      
      // finish音声を再生
      const percentage = Math.round((score / totalAnswered) * 100);
      console.log(`[ExperimentQuiz] Result: score=${score}/${totalAnswered} (${percentage}%), isNewRecord=${isNewRecord}, isRankIn=${isRankIn}`);
      if (isNewRecord) {
        console.log('[ExperimentQuiz] Playing finish sound: type 3 (最高記録更新)');
        playFinishSound(3); // 最高記録更新
      } else if (isRankIn) {
        console.log('[ExperimentQuiz] Playing finish sound: type 2 (ランクイン)');
        playFinishSound(2); // ランクイン
      } else if (percentage === 100) {
        console.log('[ExperimentQuiz] Playing finish sound: type 5 (満点)');
        playFinishSound(5); // 満点で記録更新でない
      } else if (percentage >= 60) {
        console.log('[ExperimentQuiz] Playing finish sound: type 1 (60%以上)');
        playFinishSound(1); // 60%以上
      } else {
        console.log('[ExperimentQuiz] Playing finish sound: type 4 (60%未満)');
        playFinishSound(4); // 60%未満
      }
    }
  }, [isFinished, totalAnswered, score, pointScore, category, quizSettings]);

  // quizSettings.startIndexが変更された時（Next押下時）に状態をリセット
  useEffect(() => {
    if (quizSettings?.startIndex !== undefined) {
      setCurrentIndex(0);
      setSelectedAnswer(null);
      resetAnswerFeedback();
      setShowResult(false);
      setScore(0);
      setTotalAnswered(0);
      setPointScore(0);
      setIsFinished(false);
      setQuestionStartTime(Date.now());
      setLastQuestionId(null);
      setConsecutiveCount(0);
      questionLogsRef.current = []; // 問題ログをリセット
    }
  }, [quizSettings?.startIndex]);

  // クイズ終了時の処理
  if (isFinished) {
    const mode = `experiment-${category}`;
    const rangeKey = quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-10'
      ? getRangeKey('batch-10', quizSettings.startIndex)
      : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-20'
      ? getRangeKey('batch-20', quizSettings.startIndex)
      : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-40'
      ? getRangeKey('batch-40', quizSettings.startIndex)
      : getRangeKey(quizSettings?.questionCountMode || 'all', undefined, quizSettings?.allQuestionCount);

    return (
      <QuizSummary
        score={score}
        total={totalAnswered}
        pointScore={pointScore}
        onRestart={() => {
          questionLogsRef.current = [];
          setCurrentIndex(0);
          setSelectedAnswer(null);
          resetAnswerFeedback();
      setShowResult(false);
          setScore(0);
          setTotalAnswered(0);
          setIsFinished(false);
          setPointScore(0);
          setQuestionStartTime(Date.now());
          setLastQuestionId(null);
          setConsecutiveCount(0);
        }}
        onBack={onBack}
        mode={mode}
        rangeKey={rangeKey}
        onNext={onNextRange}
      />
    );
  }

  const handleReset = () => {
    setCurrentIndex(0);
    setSelectedAnswer(null);
    resetAnswerFeedback();
      setShowResult(false);
    setScore(0);
    setTotalAnswered(0);
    setPointScore(0);
    setIsFinished(false);
    setQuestionStartTime(Date.now());
    setLastQuestionId(null);
    setConsecutiveCount(0);
    questionLogsRef.current = []; // 問題ログをリセット
  };

  const mode = `experiment-${category}`;
  const rangeKey = quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-10'
    ? getRangeKey('batch-10', quizSettings.startIndex)
    : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-20'
    ? getRangeKey('batch-20', quizSettings.startIndex)
    : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-40'
    ? getRangeKey('batch-40', quizSettings.startIndex)
    : getRangeKey(quizSettings?.questionCountMode || 'all', undefined, quizSettings?.allQuestionCount);

  return (
    <div className="quiz-container study" data-quiz="experiment">
      <StudyHeader title={category === 'inorganic' ? '無機化学Drill' : '有機化学Drill'} current={currentIndex + 1} total={filteredExperiments.length}
        onBack={onBack} onReset={handleReset}
        score={<ScoreDisplay score={score} totalAnswered={totalAnswered} pointScore={pointScore}
          showPoints mode={mode} rangeKey={rangeKey} />} />
      <StudyBoard onAdvance={showResult && !isFinished ? handleNext : undefined}>
        <div className="question-section">
          <span className="question-text-inline"><ChemicalText text={currentExperiment.question} /></span>
        </div>
        <div className="options-container">
          {options.map((option) => {
            const optionNumber = option.id;
            const isSelected = selectedAnswer === optionNumber;
            const isCorrect = optionNumber === currentExperiment.correctAnswer;
            const showCorrect = showResult && isCorrect;
            const showIncorrect = showResult && isSelected && !isCorrect;

            return (
              <button
                key={option.id}
                className={`option-button ${
                  showCorrect ? 'correct' : ''
                } ${
                  showIncorrect ? 'incorrect' : ''
                } ${isSelected ? 'selected' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleAnswer(optionNumber);
                }}
                disabled={showResult}
              >
                <ChemicalText text={option.text} />
                {showCorrect && <span className="result-icon">✓</span>}
                {showIncorrect && <span className="result-icon">✗</span>}
              </button>
            );
          })}
        </div>
        {showResult && (
          <StudyResult correct={selectedAnswer === currentExperiment.correctAnswer} next={handleNext}>
            <AiTutorPanel question={{ id: currentExperiment.questionId || currentExperiment.question, mode: 'experiment', category, prompt: currentExperiment.question, correct: options.find(o => o.id === currentExperiment.correctAnswer)?.text || '', selected: options.find(o => o.id === selectedAnswer)?.text || '', explanation: currentExperiment.explanation, correctId: String(currentExperiment.correctAnswer), selectedId: String(selectedAnswer), }} />
            <LearningPoint point={currentExperiment.explanation} reason={knowledgeReason(currentExperiment, selectedAnswer)} />
          </StudyResult>
        )}
      </StudyBoard>
    </div>
  );
};
