import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface LogisticPrediction {
  id: string;
  name: string;
  encryptedValue: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue: number;
}

interface SearchFilters {
  name: string;
  creator: string;
  verifiedOnly: boolean;
  minValue: number;
  maxValue: number;
}

interface UserHistory {
  action: string;
  predictionId: string;
  timestamp: number;
  details: string;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [predictions, setPredictions] = useState<LogisticPrediction[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingPrediction, setCreatingPrediction] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending" as const, 
    message: "" 
  });
  const [newPredictionData, setNewPredictionData] = useState({ 
    name: "", 
    value: "", 
    description: "",
    publicValue1: "",
    publicValue2: ""
  });
  const [selectedPrediction, setSelectedPrediction] = useState<LogisticPrediction | null>(null);
  const [searchFilters, setSearchFilters] = useState<SearchFilters>({ 
    name: "", 
    creator: "", 
    verifiedOnly: false,
    minValue: 0,
    maxValue: 1000
  });
  const [userHistory, setUserHistory] = useState<UserHistory[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting} = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevm = async () => {
      if (!isConnected) return;
      if (isInitialized) return;
      if (fhevmInitializing) return;
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('Failed to initialize FHEVM:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };
    initFhevm();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };
    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        console.warn('No contract available');
        setPredictions([]);
        return;
      }
      const businessIds = await contract.getAllBusinessIds();
      const predictionsList: LogisticPrediction[] = [];
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          predictionsList.push({
            id: businessId,
            name: businessData.name,
            encryptedValue: "0x" + businessId,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading business data:', e);
        }
      }
      setPredictions(predictionsList);
    } catch (e) {
      console.error('Failed to load data:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setPredictions([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to create predictions" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Wait for FHEVM initialization" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setShowCreateModal(true);
  };

  const createPrediction = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setCreatingPrediction(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating prediction with FHE..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract");
      const value = parseInt(newPredictionData.value) || 0;
      const businessId = `logistics-${Date.now()}`;
      const encryptedResult = await encrypt(contractAddress, address, value);
      const tx = await contract.createBusinessData(
        businessId,
        newPredictionData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newPredictionData.publicValue1) || 0,
        parseInt(newPredictionData.publicValue2) || 0,
        newPredictionData.description
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction..." });
      await tx.wait();
      addToHistory("CREATE", businessId, "Created new prediction");
      setTransactionStatus({ visible: true, status: "success", message: "Prediction created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      await loadData();
      setShowCreateModal(false);
      setNewPredictionData({ name: "", value: "", description: "", publicValue1: "", publicValue2: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingPrediction(false); 
    }
  };

  const handleDecryptClick = async (predictionId: string) => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    return await decryptData(predictionId);
  };

  const decryptData = async (predictionId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      const businessData = await contractRead.getBusinessData(predictionId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        addToHistory("VERIFY", predictionId, "Data already verified");
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        return storedValue;
      }
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      const encryptedValueHandle = await contractRead.getEncryptedValue(predictionId);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(predictionId, abiEncodedClearValues, decryptionProof)
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      addToHistory("DECRYPT", predictionId, `Decrypted value: ${clearValue}`);
      await loadData();
      setTransactionStatus({ visible: true, status: "success", message: "Decryption verified!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      return Number(clearValue);
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadData();
        return null;
      }
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
  };

  const handleCheckAvailable = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      const available = await contract.isAvailable();
      if (available) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Contract is available" 
        });
        addToHistory("CHECK", "", "Checked contract availability");
      } else {
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "Contract not available" 
        });
      }
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
    } catch (e) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to check availability" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
    }
  };

  const addToHistory = (action: string, predictionId: string, details: string) => {
    const newHistory: UserHistory = {
      action,
      predictionId,
      timestamp: Date.now(),
      details
    };
    setUserHistory(prev => [newHistory, ...prev.slice(0, 9)]);
  };

  const filteredPredictions = predictions.filter(prediction => {
    if (searchFilters.name && !prediction.name.toLowerCase().includes(searchFilters.name.toLowerCase())) return false;
    if (searchFilters.creator && !prediction.creator.toLowerCase().includes(searchFilters.creator.toLowerCase())) return false;
    if (searchFilters.verifiedOnly && !prediction.isVerified) return false;
    if (prediction.publicValue1 < searchFilters.minValue || prediction.publicValue1 > searchFilters.maxValue) return false;
    return true;
  });

  const getStatistics = () => {
    const total = predictions.length;
    const verified = predictions.filter(p => p.isVerified).length;
    const avgValue = predictions.length > 0 
      ? predictions.reduce((sum, p) => sum + p.publicValue1, 0) / predictions.length 
      : 0;
    const today = new Date().toDateString();
    const todayPredictions = predictions.filter(p => 
      new Date(p.timestamp * 1000).toDateString() === today
    ).length;
    return { total, verified, avgValue, todayPredictions };
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="metal-spinner"></div>
      <p>Loading logistics predictions...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo-section">
          <h1>LogisticsDemandSafe</h1>
          <p>FHE-Protected Supply Chain Privacy</p>
        </div>
        <div className="header-actions">
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>

      <div className="main-layout">
        <div className="left-panel">
          <div className="panel metal-panel">
            <h3>Statistics</h3>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-value gold">{getStatistics().total}</div>
                <div className="stat-label">Total Predictions</div>
              </div>
              <div className="stat-item">
                <div className="stat-value gold">{getStatistics().verified}</div>
                <div className="stat-label">Verified</div>
              </div>
              <div className="stat-item">
                <div className="stat-value gold">{getStatistics().avgValue.toFixed(1)}</div>
                <div className="stat-label">Avg Value</div>
              </div>
              <div className="stat-item">
                <div className="stat-value gold">{getStatistics().todayPredictions}</div>
                <div className="stat-label">Today</div>
              </div>
            </div>
          </div>

          <div className="panel metal-panel">
            <h3>Smart Chart</h3>
            <div className="chart-container">
              {predictions.slice(0, 5).map((pred, index) => (
                <div key={pred.id} className="chart-bar">
                  <div className="bar-label">{pred.name.substring(0, 10)}...</div>
                  <div className="bar-track">
                    <div 
                      className="bar-fill" 
                      style={{ width: `${Math.min(100, pred.publicValue1 * 10)}%` }}
                    ></div>
                  </div>
                  <div className="bar-value">{pred.publicValue1}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="panel metal-panel">
            <div className="panel-header">
              <h3>User History</h3>
              <button 
                className="history-toggle"
                onClick={() => setShowHistory(!showHistory)}
              >
                {showHistory ? "Hide" : "Show"}
              </button>
            </div>
            {showHistory && (
              <div className="history-list">
                {userHistory.length === 0 ? (
                  <div className="no-history">No history yet</div>
                ) : (
                  userHistory.map((history, index) => (
                    <div key={index} className="history-item">
                      <div className="history-action">{history.action}</div>
                      <div className="history-details">{history.details}</div>
                      <div className="history-time">
                        {new Date(history.timestamp).toLocaleTimeString()}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        <div className="right-panel">
          <div className="panel metal-panel">
            <div className="controls-row">
              <div className="search-section">
                <input 
                  type="text" 
                  placeholder="Search predictions..."
                  value={searchFilters.name}
                  onChange={(e) => setSearchFilters({...searchFilters, name: e.target.value})}
                  className="search-input"
                />
                <input 
                  type="text" 
                  placeholder="Filter by creator..."
                  value={searchFilters.creator}
                  onChange={(e) => setSearchFilters({...searchFilters, creator: e.target.value})}
                  className="search-input"
                />
                <label className="checkbox-label">
                  <input 
                    type="checkbox" 
                    checked={searchFilters.verifiedOnly}
                    onChange={(e) => setSearchFilters({...searchFilters, verifiedOnly: e.target.checked})}
                  />
                  Verified Only
                </label>
                <div className="range-filter">
                  <input 
                    type="range" 
                    min="0" 
                    max="1000" 
                    value={searchFilters.minValue}
                    onChange={(e) => setSearchFilters({...searchFilters, minValue: parseInt(e.target.value)})}
                  />
                  <span>Value: {searchFilters.minValue}-{searchFilters.maxValue}</span>
                </div>
              </div>
              <div className="action-buttons">
                <button 
                  className="metal-btn primary"
                  onClick={handleCreateClick}
                  disabled={!isConnected || !isInitialized}
                >
                  + Create
                </button>
                <button 
                  className="metal-btn"
                  onClick={loadData}
                  disabled={isRefreshing}
                >
                  {isRefreshing ? "Refreshing..." : "Refresh"}
                </button>
                <button 
                  className="metal-btn"
                  onClick={handleCheckAvailable}
                >
                  Check
                </button>
              </div>
            </div>
          </div>

          <div className="panel metal-panel">
            <h3>Predictions List</h3>
            <div className="predictions-list">
              {filteredPredictions.length === 0 ? (
                <div className="no-predictions">
                  <p>No predictions found</p>
                  {!isConnected && (
                    <p className="connect-prompt">Connect wallet to create predictions</p>
                  )}
                </div>
              ) : (
                filteredPredictions.map((prediction) => (
                  <div 
                    key={prediction.id} 
                    className={`prediction-item ${prediction.isVerified ? 'verified' : ''}`}
                    onClick={() => setSelectedPrediction(prediction)}
                  >
                    <div className="prediction-header">
                      <div className="prediction-name">{prediction.name}</div>
                      <div className="prediction-status">
                        {prediction.isVerified ? "✅ Verified" : "🔐 Encrypted"}
                      </div>
                    </div>
                    <div className="prediction-details">
                      <span>Creator: {prediction.creator.substring(0, 6)}...{prediction.creator.substring(38)}</span>
                      <span>Value: {prediction.publicValue1}</span>
                      <span>{new Date(prediction.timestamp * 1000).toLocaleDateString()}</span>
                    </div>
                    <div className="prediction-actions">
                      <button 
                        className="metal-btn small"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDecryptClick(prediction.id);
                        }}
                        disabled={!isConnected || !isInitialized}
                      >
                        {prediction.isVerified ? "Verified" : "Decrypt"}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Create Prediction</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            <div className="modal-body">
              <div className="fhe-notice">
                <strong>FHE Encryption</strong>
                <p>Prediction value encrypted with Zama FHE (Integer only)</p>
              </div>
              <div className="form-group">
                <label>Name *</label>
                <input 
                  type="text" 
                  value={newPredictionData.name}
                  onChange={(e) => setNewPredictionData({...newPredictionData, name: e.target.value})}
                  placeholder="Enter prediction name"
                />
              </div>
              <div className="form-group">
                <label>Prediction Value (Integer) *</label>
                <input 
                  type="number" 
                  value={newPredictionData.value}
                  onChange={(e) => setNewPredictionData({...newPredictionData, value: e.target.value})}
                  placeholder="Encrypted integer value"
                  min="0"
                />
                <div className="data-type">FHE Encrypted</div>
              </div>
              <div className="form-group">
                <label>Public Value 1 *</label>
                <input 
                  type="number" 
                  value={newPredictionData.publicValue1}
                  onChange={(e) => setNewPredictionData({...newPredictionData, publicValue1: e.target.value})}
                  placeholder="Public integer"
                  min="0"
                />
                <div className="data-type">Public Data</div>
              </div>
              <div className="form-group">
                <label>Description</label>
                <input 
                  type="text" 
                  value={newPredictionData.description}
                  onChange={(e) => setNewPredictionData({...newPredictionData, description: e.target.value})}
                  placeholder="Enter description"
                />
              </div>
            </div>
            <div className="modal-footer">
              <button 
                onClick={() => setShowCreateModal(false)}
                className="metal-btn"
              >
                Cancel
              </button>
              <button 
                onClick={createPrediction}
                disabled={creatingPrediction || isEncrypting || !newPredictionData.name || !newPredictionData.value}
                className="metal-btn primary"
              >
                {creatingPrediction || isEncrypting ? "Creating..." : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedPrediction && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>Prediction Details</h2>
              <button onClick={() => setSelectedPrediction(null)} className="close-modal">&times;</button>
            </div>
            <div className="modal-body">
              <div className="detail-grid">
                <div className="detail-item">
                  <span>Name:</span>
                  <strong>{selectedPrediction.name}</strong>
                </div>
                <div className="detail-item">
                  <span>Creator:</span>
                  <strong>{selectedPrediction.creator}</strong>
                </div>
                <div className="detail-item">
                  <span>Public Value 1:</span>
                  <strong>{selectedPrediction.publicValue1}</strong>
                </div>
                <div className="detail-item">
                  <span>Created:</span>
                  <strong>{new Date(selectedPrediction.timestamp * 1000).toLocaleString()}</strong>
                </div>
                <div className="detail-item">
                  <span>Status:</span>
                  <strong className={selectedPrediction.isVerified ? "verified" : "encrypted"}>
                    {selectedPrediction.isVerified ? "Verified" : "Encrypted"}
                  </strong>
                </div>
                <div className="detail-item full-width">
                  <span>Description:</span>
                  <p>{selectedPrediction.description}</p>
                </div>
              </div>
              <div className="fhe-section">
                <h3>FHE Decryption</h3>
                <div className="fhe-status">
                  {selectedPrediction.isVerified ? (
                    <div className="verified-status">
                      <div className="status-icon">✅</div>
                      <div className="status-text">
                        <strong>On-chain Verified</strong>
                        <p>Decrypted value: {selectedPrediction.decryptedValue}</p>
                      </div>
                    </div>
                  ) : (
                    <div className="encrypted-status">
                      <div className="status-icon">🔐</div>
                      <div className="status-text">
                        <strong>FHE Encrypted</strong>
                        <p>Value protected by Zama FHE</p>
                      </div>
                    </div>
                  )}
                </div>
                {!selectedPrediction.isVerified && (
                  <button 
                    className="metal-btn primary"
                    onClick={() => handleDecryptClick(selectedPrediction.id)}
                    disabled={!isConnected || !isInitialized}
                  >
                    {!isConnected ? "Connect Wallet" : "Decrypt & Verify"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {transactionStatus.visible && (
        <div className="notification-modal">
          <div className={`notification-content ${transactionStatus.status}`}>
            <div className="notification-icon">
              {transactionStatus.status === "pending" && <div className="metal-spinner"></div>}
              {transactionStatus.status === "success" && "✓"}
              {transactionStatus.status === "error" && "✗"}
            </div>
            <div className="notification-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;